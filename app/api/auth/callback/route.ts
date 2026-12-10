import { GET as installed } from "../installed/route.ts";
export const dynamic = "force-dynamic";

// Old address. Sign-in no longer comes back here, so it never exchanges a code; it behaves like the Setup URL.
export const GET = installed;
