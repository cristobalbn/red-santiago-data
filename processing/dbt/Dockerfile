# dbt (Gold) for AWS Lambda. Built and pushed by `make dbt-image`.
FROM python:3.15-slim-bookworm AS dependencies

WORKDIR /build
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv==0.13.9 \
 && uv export --no-dev --extra lambda --no-hashes --no-emit-project --locked -o requirements.txt \
 && uv pip install --no-cache --no-deps --target /opt/dbt -r requirements.txt

FROM python:3.15-slim-bookworm

ENV PYTHONPATH=/opt/dbt \
    PYTHONDONTWRITEBYTECODE=1
WORKDIR /var/task
COPY --from=dependencies /opt/dbt /opt/dbt

COPY dbt_project.yml profiles.yml lambda_handler.py ./
COPY models ./models
COPY macros ./macros
COPY tests ./tests
COPY scripts ./scripts

ENTRYPOINT ["/usr/local/bin/python", "-m", "awslambdaric"]
CMD ["lambda_handler.handler"]
