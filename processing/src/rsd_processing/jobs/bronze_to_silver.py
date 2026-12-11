"""Glue/Spark job: rebuild Silver from the bronze route versions (last of each day).

Full rebuild on each run: the whole history is a few MB, so this is simpler
and idempotent compared to incremental merges.

AWS Glue:
    --source_path s3://<lake>/bronze/redcl/recorrido/
    --target_path s3://<lake>/silver/
    --catalog_database rsd_dev_silver      (optional: register tables)
    --built_from_run <id>                  (optional: id of the sweep or Step Functions
                                            execution that triggered the rebuild; Glue keeps it
                                            in the job run arguments and the job logs it)
Local (plain PySpark, optional; the team validates in AWS):
    spark-submit bronze_to_silver.py --source_path data/lake/bronze/redcl/recorrido/
                                     --target_path data/lake/silver/
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
from datetime import date

from pyspark.sql import SparkSession
from pyspark.sql.types import (
    BooleanType,
    DateType,
    DoubleType,
    IntegerType,
    LongType,
    StringType,
    StructField,
    StructType,
)

from rsd_processing.silver import (
    TABLE_DESCRIPTIONS,
    TABLES,
    VERSION_COLUMNS,
    flatten_route,
    last_of_each_day,
    parse_version_key,
)

SPARK_TYPES = {
    "string": StringType(),
    "int": IntegerType(),
    "bigint": LongType(),
    "double": DoubleType(),
    "boolean": BooleanType(),
    "date": DateType(),
}
VERSION_GLOB = "codsint=*/fetched_date=*/*.json.gz"  # excludes latest.json.gz


def schema_for(table: str) -> StructType:
    columns = TABLES[table] + VERSION_COLUMNS
    return StructType([StructField(name, SPARK_TYPES[kind], True) for name, kind in columns])


def explode_file(item: tuple[str, bytes]):
    path, body = item
    code, fetched, digest = parse_version_key(path)
    payload = json.loads(gzip.decompress(body))
    version = {"content_hash": digest, "fetched_date": date.fromisoformat(fetched)}
    for table, rows in flatten_route(code, payload).items():
        for row in rows:
            yield table, {**row, **version}


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source_path", required=True)
    parser.add_argument("--target_path", required=True)
    parser.add_argument("--catalog_database")
    parser.add_argument("--built_from_run")
    # Glue injects extra arguments (--JOB_NAME, --job-bookmark-option, ...)
    args, _unknown = parser.parse_known_args(argv)
    return args


def main(argv: list[str]) -> None:
    args = parse_args(argv)
    print(f"built_from_run: {args.built_from_run or '-'}")
    spark = SparkSession.builder.appName("rsd-bronze-to-silver").getOrCreate()
    source = args.source_path.rstrip("/") + "/" + VERSION_GLOB

    files = (
        spark.read.format("binaryFile").load(source).select("path", "modificationTime", "content")
    )
    listing = files.select("path", "modificationTime").collect()
    wanted = last_of_each_day((row.path, row.modificationTime) for row in listing)
    rows = (
        files.rdd.filter(lambda row: row.path in wanted)
        .flatMap(lambda row: explode_file((row.path, bytes(row.content))))
        .cache()
    )
    for table in TABLES:
        schema = schema_for(table)
        data = rows.filter(lambda item, t=table: item[0] == t).map(
            lambda item, s=schema: tuple(item[1].get(field.name) for field in s.fields)
        )
        frame = spark.createDataFrame(data, schema).coalesce(1)  # tiny tables: avoid small files
        path = f"{args.target_path.rstrip('/')}/{table}/"
        writer = frame.write.mode("overwrite").format("parquet").option("compression", "snappy")
        if args.catalog_database:
            name = f"{args.catalog_database}.{table}"
            writer.option("path", path).saveAsTable(name)
            comment = TABLE_DESCRIPTIONS[table].replace("'", "")
            spark.sql(f"ALTER TABLE {name} SET TBLPROPERTIES ('comment' = '{comment}')")
        else:
            writer.save(path)
        print(f"{table}: {frame.count()} rows -> {path}")
    spark.stop()


if __name__ == "__main__":
    main(sys.argv[1:])
