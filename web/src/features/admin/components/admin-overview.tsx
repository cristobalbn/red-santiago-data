import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

import { listAreas, listAuditLog, listEditableRoles, listOpenInvitations, listUsers } from "../server/queries";
import { Areas } from "./areas";
import { InviteUserForm } from "./invite-user-form";
import { OpenInvitations } from "./open-invitations";
import { RoleViewsForm } from "./role-views-form";
import { UserRowActions } from "./user-row-actions";

const ACTION_LABEL: Record<string, string> = {
  "auth.login": "Inicio de sesión",
  "auth.logout": "Cierre de sesión",
  "platform.sync": "Sincronización",
  "explorer.query": "Consulta SQL",
  "admin.user_invited": "Usuario invitado",
  "admin.role_changed": "Rol cambiado",
  "admin.user_disabled": "Usuario desactivado",
  "admin.user_enabled": "Usuario activado",
  "admin.user_enable_requested": "Reactivación solicitada",
  "admin.cognito_disabled": "Baja confirmada en Cognito",
  "admin.cognito_disable_failed": "Baja sin confirmar en Cognito",
  "admin.cognito_enabled": "Alta confirmada en Cognito",
  "admin.cognito_enable_failed": "Reactivación sin confirmar en Cognito",
  "admin.invitation_requested": "Invitación registrada",
  "admin.invitation_retried": "Invitación reintentada",
  "admin.invitation_discarded": "Invitación descartada",
  "admin.role_permissions_changed": "Permisos de rol cambiados",
  "admin.area_created": "Área creada",
  "admin.area_updated": "Área modificada",
  "admin.area_deleted": "Área eliminada",
  "admin.request_failed": "Operación sin completar",
  "auth.mfa_totp_requested": "Alta de TOTP solicitada",
  "auth.mfa_totp_enabled": "TOTP activado",
  "auth.mfa_totp_failed": "Alta de TOTP fallida",
};

const REQUEST_LABEL: Record<string, string> = {
  invite_user: "invitar usuario",
  retry_invitation: "reintentar invitación",
  discard_invitation: "descartar invitación",
  set_role_views: "permisos de rol",
  create_area: "crear área",
  update_area: "modificar área",
  delete_area: "eliminar área",
  change_role: "cambiar rol",
  set_active: "activar o desactivar",
};

export async function AdminOverview() {
  const [{ actorId, users }, audit, invitations, editableRoles, areas] = await Promise.all([
    listUsers(),
    listAuditLog(),
    listOpenInvitations(),
    listEditableRoles(),
    listAreas(),
  ]);

  return (
    <>
      <Panel
        id="invite-user"
        title="Invitar usuario"
        description="El registro es solo por invitación: Cognito envía una contraseña temporal al correo indicado."
      >
        <InviteUserForm areas={areas} />
      </Panel>

      {invitations.length ? (
        <Panel
          id="open-invitations"
          flush
          title="Invitaciones sin confirmar"
          description="No conceden acceso. Reintentar solo da de alta si Cognito demuestra que la identidad es de esta invitación."
        >
          <OpenInvitations invitations={invitations} />
        </Panel>
      ) : null}

      <Panel
        id="users"
        flush
        title="Usuarios"
        description="Un rol por usuario: admin (todo), analyst (consultas SQL), viewer (solo lectura) o un área."
      >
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
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-[0.6875rem] font-semibold text-foreground"
                      >
                        {(user.displayName ?? user.email).slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium">{user.displayName ?? user.email}</div>
                        {user.displayName ? <div className="text-xs text-muted-foreground">{user.email}</div> : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusPill tone={user.isActive ? "positive" : "neutral"}>{user.isActive ? "Activo" : "Inactivo"}</StatusPill>
                    {user.cognitoUnknown ? <div className="mt-1 text-xs text-destructive">Cognito: estado desconocido</div> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Nunca (invitado)"}
                  </TableCell>
                  <TableCell>
                    <UserRowActions
                      userId={user.id}
                      email={user.email}
                      areas={areas}
                      role={user.roleValue}
                      isActive={user.isActive}
                      cognitoUnknown={user.cognitoUnknown}
                      isSelf={user.id === actorId}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      </Panel>

      <Panel
        id="areas"
        title="Áreas de analistas"
        description="Cada área ve solo las páginas marcadas, desde la siguiente petición. Se asigna a usuarios e invitaciones como un rol."
      >
        <Areas areas={areas} />
      </Panel>

      <Panel
        id="role-views"
        title="Permisos de vista por rol"
        description="Se aplican desde la siguiente petición. No cambian acciones: analyst conserva las consultas SQL aunque pierda vistas, y admin no se edita."
      >
        <div className="grid gap-6 md:grid-cols-2">
          {editableRoles.map((role) => (
            <RoleViewsForm key={role.name} role={role.name} permissions={role.permissions} />
          ))}
        </div>
      </Panel>

      <Panel id="audit" flush title="Auditoría" description="Últimas 100 acciones registradas.">
          <Table scrollLabel="Tabla de auditoría">
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Usuario</TableHead>
                <TableHead>Acción</TableHead>
                <TableHead>Objeto</TableHead>
                <TableHead>Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audit.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(entry.occurredAt)}</TableCell>
                  <TableCell>{entry.actor ?? "—"}</TableCell>
                  <TableCell className="font-medium">
                    {ACTION_LABEL[entry.action] ?? entry.action}
                    {entry.request ? `: ${REQUEST_LABEL[entry.request] ?? entry.request}` : ""}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {entry.entity}
                    {entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ""}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {entry.result ? (
                      <>
                        <StatusPill tone="neutral">{entry.result === "partial" ? "Parcial" : "No realizado"}</StatusPill>
                        {entry.reason ? <div className="mt-1">{entry.reason}</div> : null}
                      </>
                    ) : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      </Panel>
    </>
  );
}
