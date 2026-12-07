import { getNetworkFilterOptions } from "../server/queries";
import { NetworkFilterBar } from "./network-filter-bar";

export async function NetworkFilterBarServer() {
  const { operators, comunas } = await getNetworkFilterOptions();
  return <NetworkFilterBar operators={operators} comunas={comunas} />;
}
