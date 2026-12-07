import { redirect } from "next/navigation";

import { HOME_HREF } from "@/config/navigation";

export default function HomePage() {
  redirect(HOME_HREF);
}
