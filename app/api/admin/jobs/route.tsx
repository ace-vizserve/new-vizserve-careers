import { createClient } from "@/lib/server";
import { NextResponse } from "next/server";
import { hasAppAccess } from "@/lib/app-access";
import { createAdminClient } from "@/lib/server-admin";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !hasAppAccess(user)) return { supabase: null, user: null, error: true };
  return { supabase, user, error: false };
}

// Every signed-in ATS user may read jobs; guests may not change them.
// Writes go through the service role because table grants for the
// `authenticated` role are read-only.
async function requireEditor() {
  const { supabase, error } = await requireAdmin();
  if (error) return { db: null, res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { data: { user } } = await supabase!.auth.getUser();
  const { data: profile } = await supabase!
    .from("profiles")
    .select("role")
    .eq("user_id", user!.id)
    .maybeSingle();
  if (profile?.role === "guest") {
    return { db: null, res: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { db: createAdminClient(), res: null };
}

// GET all jobs (admin sees both active + inactive)
export async function GET() {
  const { supabase, error } = await requireAdmin();
  if (error) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error: dbError } = await supabase!
    .from("jobs")
    .select("*")
    .order("created_at", { ascending: false });

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

// POST create new job
export async function POST(req: Request) {
  const { db, res } = await requireEditor();
  if (res) return res;

  const body = await req.json();
  const { data, error: dbError } = await db!
    .from("jobs")
    .insert(sanitizeJob(body))
    .select("id")
    .single();

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

function sanitizeJob(body: any) {
  return {
    position_name:    String(body.position_name    ?? "").trim(),
    description:      String(body.description      ?? "").trim(),
    location:         String(body.location         ?? "").trim(),
    city:             String(body.city             ?? "").trim(),
    state:            String(body.state            ?? "").trim(),
    country:          String(body.country          ?? "").trim(),
    employment_type:  String(body.employment_type  ?? "Full-Time").trim(),
    contract_details: String(body.contract_details ?? "").trim(),
    is_remote:        Boolean(body.is_remote),
    headcount:        body.headcount ? Number(body.headcount) : 1,
    salary_min:       body.salary_min ? Number(body.salary_min) : null,
    salary_max:       body.salary_max ? Number(body.salary_max) : null,
    currency:         String(body.currency         ?? "PHP").trim(),
    frequency:        String(body.frequency        ?? "Monthly").trim(),
    requirements:     Array.isArray(body.requirements) ? body.requirements : [],
    benefits:         Array.isArray(body.benefits)      ? body.benefits      : [],
    urgently_hiring:  Boolean(body.urgently_hiring),
    easily_apply:     Boolean(body.easily_apply),
    org_name:         String(body.org_name         ?? "VizServe").trim(),
    org_logo:         String(body.org_logo         ?? "/assets/logo.png").trim(),
    org_website:      String(body.org_website      ?? "https://vizserve.com").trim(),
    is_active:        body.is_active !== false,
  };
}