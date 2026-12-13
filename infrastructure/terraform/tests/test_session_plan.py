"""The GitHub web session plans with -target; its dependencies must stay readable by the deploy role.

Run: python infrastructure/terraform/tests/test_session_plan.py

Works on a temporary copy of the configuration without backend, tfvars or lambda.zip, with mocked
providers: no AWS credentials or calls. `terraform init` may download providers from the registry.
"""

import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "scripts" / "apply-web-session.sh"
PERMISSIONS = ROOT / "infrastructure/terraform/environments/github/permissions.tf"
DEV = "infrastructure/terraform/environments/dev"

# The only pipeline resource the session plan may refresh, and only because the role can read it.
ALLOWED = {"module.orchestration.aws_ssm_parameter.dbt_image_tag"}
PIPELINE = re.compile(r"^module\.(orchestration|ingestion|processing|database)\.aws_\w+\.\w+$")

MOCKS = r"""
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_data "aws_availability_zones" {
    defaults = { names = ["us-east-2a", "us-east-2b"] }
  }
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_data "aws_region" {
    defaults = { region = "us-east-2" }
  }
}
mock_provider "random" {}
mock_provider "archive" {}
"""


def targets():
    return re.findall(r"^  (module\.\S+)$", SCRIPT.read_text(encoding="utf-8"), re.MULTILINE)


def tftest(operator_name):
    """A targeted session plan, then the operator output of the orchestration module alone."""
    return MOCKS + f"""
run "session_plan_without_lambda_zip" {{
  command = plan
  variables {{
    admin_email   = "admin@example.test"
    web_enabled   = true
    web_image_tag = "test"
  }}
  plan_options {{
    target = [{", ".join(targets())}]
  }}
}}

run "operator_name_output" {{
  command = plan
  module {{
    source = "../../modules/orchestration"
  }}
  variables {{
    name_prefix            = "rsd-dev"
    data_lake_bucket       = "lake"
    data_lake_bucket_arn   = "arn:aws:s3:::lake"
    processing_src_dir     = "../../../../processing/src"
    athena_workgroup       = "workgroup"
    silver_database        = "silver"
    gold_database          = "gold"
    glue_job_name          = "job"
    finalizer_function_arn = "arn:aws:lambda:us-east-2:111122223333:function:finalizer"
    planner_function_arn   = "arn:aws:lambda:us-east-2:111122223333:function:planner"
    routes_queue_url       = "https://sqs.us-east-2.amazonaws.com/111122223333/routes"
    routes_queue_arn       = "arn:aws:sqs:us-east-2:111122223333:routes"
    lambda_zip             = "lambda.zip"
  }}
  plan_options {{
    target = [aws_ssm_parameter.dbt_image_tag]
  }}
  assert {{
    condition     = output.operator_function_name == {operator_name}
    error_message = "unexpected operator_function_name"
  }}
}}
"""


class SessionPlanTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.copy = Path(temp.name)
        # An explicit list of suffixes: tfvars, backend.hcl and .terraform never leave the repository.
        for folder in (DEV, "infrastructure/terraform/modules", "processing/src"):
            for path in (ROOT / folder).rglob("*"):
                if ".terraform" in path.parts or not path.is_file():
                    continue
                if path.suffix in {".tf", ".svg", ".py"} or path.name == ".terraform.lock.hcl":
                    destination = cls.copy / path.relative_to(ROOT)
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(path, destination)

        cls.dev = cls.copy / DEV
        main = cls.dev / "main.tf"
        text, removed = re.subn(r'\n  backend "s3" \{.*?\n  \}\n', "\n", main.read_text(encoding="utf-8"), flags=re.DOTALL)
        assert removed == 1, "backend block not found"
        main.write_text(text, encoding="utf-8")
        (cls.dev / "session.tftest.hcl").write_text(tftest("null"), encoding="utf-8")

        cls.env = {key: value for key, value in os.environ.items() if not key.startswith(("AWS_", "TF_"))}
        cls.env.update(AWS_CONFIG_FILE=os.devnull, AWS_SHARED_CREDENTIALS_FILE=os.devnull, AWS_EC2_METADATA_DISABLED="true")
        if cache := os.environ.get("TF_PLUGIN_CACHE_DIR"):
            cls.env["TF_PLUGIN_CACHE_DIR"] = cache
        cls.terraform("init", "-backend=false", "-input=false", "-lockfile=readonly")

    @classmethod
    def terraform(cls, *args):
        result = subprocess.run(["terraform", *args], cwd=cls.dev, env=cls.env, capture_output=True, encoding="utf-8")
        if result.returncode:
            raise AssertionError(f"terraform {args[0]} failed:\n{result.stdout}\n{result.stderr}")
        return result.stdout

    def closure(self):
        """Everything Terraform pulls into a plan of the session targets."""
        edges = {}
        clean = lambda node: node.removeprefix("[root] ").removesuffix(" (expand)")
        for source, destination in re.findall(r'"(.+?)" -> "(.+?)"', self.terraform("graph", "-type=plan")):
            edges.setdefault(clean(source), set()).add(clean(destination))
        missing = [target for target in targets() if target not in edges]
        self.assertEqual(missing, [], "targets not found in the graph")
        seen, pending = set(), targets()
        while pending:
            node = pending.pop()
            if node not in seen:
                seen.add(node)
                pending.extend(edges.get(node, ()))
        return seen

    def test_targets_pull_in_only_the_readable_pipeline_resource(self):
        self.assertEqual(len(targets()), 9)
        self.assertEqual({node for node in self.closure() if PIPELINE.match(node)}, ALLOWED)

    def test_deploy_role_can_read_that_resource(self):
        blocks = re.split(r"\n\s*\{\n", PERMISSIONS.read_text(encoding="utf-8"))
        statements = [block for block in blocks if "parameter/rsd/dev/dbt/image_tag" in block]
        self.assertEqual(len(statements), 1)
        for action in ("ssm:GetParameter", "ssm:ListTagsForResource"):
            self.assertIn(f'"{action}"', statements[0])

    def test_plan_completes_without_lambda_zip_and_keeps_null_operator(self):
        self.assertFalse((self.copy / "ingestion/build/lambda.zip").exists())
        self.assertIn("2 passed, 0 failed", self.terraform("test", "-no-color"))

    def test_published_dbt_image_keeps_the_operator_name(self):
        """Edits the copy: a configured value cannot be overridden from a test file."""
        main = self.copy / "infrastructure/terraform/modules/orchestration/main.tf"
        original = main.read_text(encoding="utf-8")
        text, replaced = re.subn(r'(insecure_value\s*=\s*)"none"', r'\1"published"', original)
        self.assertEqual(replaced, 1)
        tests = self.dev / "session.tftest.hcl"
        zip_file = self.dev / "lambda.zip"
        try:
            main.write_text(text, encoding="utf-8")
            tests.write_text(tftest('"rsd-dev-operator"'), encoding="utf-8")
            # The module run creates the operator itself; the targeted root plan never reads this file.
            zip_file.write_bytes(b"")
            self.assertIn("2 passed, 0 failed", self.terraform("test", "-no-color"))
        finally:
            main.write_text(original, encoding="utf-8")
            tests.write_text(tftest("null"), encoding="utf-8")
            zip_file.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
