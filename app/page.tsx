import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/dal";
import { inicioPara } from "@/lib/auth/permissions";

async function Redirigir() {
  const user = await getUser();
  redirect(user ? inicioPara(user.rol) : "/login");
  return null;
}

export default function Home() {
  return (
    <Suspense fallback={null}>
      <Redirigir />
    </Suspense>
  );
}
