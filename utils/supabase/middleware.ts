import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { verifierSecuriteRequete } from "@/lib/security";
import { createAdminIdentityMiddlewareClient } from "@/utils/supabase/admin-identity";
import { isAdminEmail } from "@/lib/admin/auth";

const PUBLIC_PREFIXES = [
  "/login",
  "/signup",
  "/mot-de-passe-oublie",
  "/reservation/merci",
  "/auth",
  "/demo",
  "/api/cron",
  "/robots.txt",
  "/favicon.ico",
  "/decouvrir-dhotel",
  "/guide",
  "/tarifs",
  "/checkout-local",
  "/downloads",
  "/local-app",
  "/api/checkout/local",
  "/api/local-bridge",
  "/api/admin",
];

export async function updateSession(request: NextRequest) {
  if (process.env.DEMBA_LOCAL_MODE === '1') {
    if (request.nextUrl.pathname === '/' || request.nextUrl.pathname === '/login') { const url = request.nextUrl.clone(); url.pathname = '/dashboard'; return NextResponse.redirect(url) }
    return NextResponse.next({ request })
  }
  // 1. Bouclier de sécurité anti-intrusion
  const reponseSecurite = verifierSecuriteRequete(request);
  if (reponseSecurite) return reponseSecurite;

  let supabaseResponse = NextResponse.next({ request });
  const { pathname } = request.nextUrl;

  // Webhooks et crons
  if (pathname.startsWith('/api/cron') || pathname.startsWith('/api/webhooks') || pathname.startsWith('/api/checkout/local') || pathname.startsWith('/api/local-bridge') || pathname.startsWith('/api/admin')) {
    return supabaseResponse;
  }

  // 2. Gestion de l'espace SuperAdmin (/admin)
  if (pathname === '/admin/login') {
    return supabaseResponse;
  }

  if (pathname.startsWith('/admin')) {
    let adminUser = null;
    try {
      adminUser = await createAdminIdentityMiddlewareClient(request, supabaseResponse)
        .auth.getUser()
        .then(({ data }: any) => data?.user);
    } catch {
      adminUser = null;
    }

    const hasLegacyAdmin = Boolean(request.cookies.get('d_hotel_admin_session')?.value);

    if (isAdminEmail(adminUser?.email) || hasLegacyAdmin) {
      return supabaseResponse;
    }

    // Non connecté ou non autorisé : redirection vers le login admin
    const returnTo = `https://d-hotel.dembasolution.com${pathname}${request.nextUrl.search}`;
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    url.search = `?next=${encodeURIComponent(returnTo)}`;
    return NextResponse.redirect(url);
  }

  // 3. Espace applicatif client de D-HOTEL
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder")) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: sessionData } = await supabase.auth.getUser();
  const connecte = Boolean(sessionData?.user);
  const aSessionDemo = Boolean(
    request.cookies.get("dhotel_demo_role")?.value ||
    request.cookies.get("d_hotel_session")?.value === "demo" ||
    request.cookies.get("dhotel_demo_session")?.value === "1"
  );
  const estAutorise = connecte || aSessionDemo;
  const estPublic = pathname === "/" || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));

  if (!estAutorise && !estPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (connecte && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
