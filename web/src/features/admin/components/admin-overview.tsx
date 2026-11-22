import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

import { listAuditLog, listUsers } from "../server/queries";
import { InviteUserForm } from "./invite-user-form";
import { UserRowActions } from "./user-row-actions";

const ACTION_LABEL: Record<string, string> = {
  "auth.login": "Inicio de sesión",
  "platform.sync": "Sincronización",
  "explorer.query": "Consulta SQL",
  "admin.user_invited": "Usuario invitado",
  "admin.role_changed": "Rol cambiado",
  "admin.user_disabled": "Usuario desactivado",
  "admin.user_enabled": "Usuario activado",
};

export async function AdminOverview() {
  const [{ actorId, users }, audit] = await Promise.all([listUsers(), listAuditLog()]);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Invitar usuario</CardTitle>
          <CardDescription>
            El registro es solo por invitación: Cognito envía una contraseña temporal al correo indicado.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InviteUserForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Usuarios</CardTitle>
          <CardDescription>Roles: admin (todo), analyst (consultas y sincronización), viewer (solo lectura).</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Usuario</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Último acceso</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="font-medium">{user.displayName ?? user.email}</div>
                    {user.displayName ? <div className="text-xs text-muted-foreground">{user.email}</div> : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant={user.isActive ? "default" : "outline"}>{user.isActive ? "Activo" : "Inactivo"}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Nunca (invitado)"}
                  </TableCell>
                  <TableCell>
                    <UserRowActions
                      userId={user.id}
                      email={user.email}
                      role={user.role}
                      isActive={user.isActive}
                      isSelf={user.id === actorId}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Auditoría</CardTitle>
          <CardDescription>Últimas 100 acciones registradas.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Usuario</TableHead>
                <TableHead>Acción</TableHead>
                <TableHead>Objeto</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audit.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap">{formatDateTime(entry.occurredAt)}</TableCell>
                  <TableCell>{entry.actor ?? "—"}</TableCell>
                  <TableCell>{ACTION_LABEL[entry.action] ?? entry.action}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {entry.entity}
                    {entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
