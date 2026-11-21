# Terraform

| Carpeta | Qué contiene | Estado |
|---|---|---|
| `bootstrap/` | Bucket del estado de Terraform (`rsd-tfstate-<cuenta>`): versionado, cifrado, privado y solo con TLS | Se aplica una vez; su propio estado vive en el mismo bucket |
| `environments/dev/` | Entorno de desarrollo. Compone los módulos | `dev/terraform.tfstate` |
| `modules/data_lake/` | Bucket del data lake: cifrado, privado, solo TLS y con ciclo de vida (resultados de Athena 7 días, cuarentena 90 días) | — |

El lock del estado usa el lockfile nativo de S3 (`use_lockfile`), sin DynamoDB.

## Uso diario
```bash
aws login                     # credenciales temporales
make tf-plan                  # revisar cambios en dev
make tf-apply                 # aplicar
```

## Recrear el bootstrap desde cero (cuenta nueva)
1. En `bootstrap/`, crea un `backend_override.tf` (está en `.gitignore`) con:
   ```hcl
   terraform {
     backend "local" {}
   }
   ```
2. Ejecuta `terraform init` y luego `terraform apply`.
3. Borra el override y migra el estado al bucket recién creado: `terraform init -migrate-state -backend-config=backend.hcl`.
4. Actualiza `backend.hcl` en `bootstrap/` y en `environments/dev/` con el nombre del nuevo bucket.
