import { ROLE_NAMES } from "../domain";

export type Area = { id: string; name: string };

/** Options of a role selector: default roles by name, areas by id. */
export function RoleOptions({ areas }: { areas: Area[] }) {
  return (
    <>
      {ROLE_NAMES.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
      {areas.length ? (
        <optgroup label="Áreas">
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}
