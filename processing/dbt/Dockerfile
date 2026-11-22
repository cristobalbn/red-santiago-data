# dbt (Gold) for AWS Lambda. Built and pushed by `make dbt-image`.
FROM public.ecr.aws/lambda/python:3.12

COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv==0.13.9 \
 && uv export --no-dev --no-hashes --no-emit-project --frozen -o /tmp/requirements.txt \
 && pip install --no-cache-dir -r /tmp/requirements.txt --target "${LAMBDA_TASK_ROOT}" \
 && pip uninstall -y uv && rm /tmp/requirements.txt

COPY dbt_project.yml profiles.yml lambda_handler.py ${LAMBDA_TASK_ROOT}/
COPY models ${LAMBDA_TASK_ROOT}/models
COPY macros ${LAMBDA_TASK_ROOT}/macros
COPY tests ${LAMBDA_TASK_ROOT}/tests
COPY scripts ${LAMBDA_TASK_ROOT}/scripts

CMD ["lambda_handler.handler"]
