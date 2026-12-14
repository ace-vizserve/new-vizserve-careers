import { createClient } from "@/lib/server";
import { NextResponse } from "next/server";
import { hasAppAccess } from "@/lib/app-access";
import { createAdminClient } from "@/lib/server-admin";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !hasAppAccess(user)) return { supabase: null, error: true };
  return { supabase, error: false };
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

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, error } = await requireAdmin();
  if (error) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { data, error: dbError } = await supabase!.from("jobs").select("*").eq("id", id).single();
  if (dbError || !data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(data);
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { db, res } = await requireEditor();
  if (res) return res;

  const { id } = await params;
  const { id: _id, created_at: _ca, updated_at: _ua, ...body } = await req.json();

  const { data, error: dbError } = await db!
    .from("jobs")
    .update(body)
    .eq("id", id)
    .select("id")
    .single();

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { db, res } = await requireEditor();
  if (res) return res;

  const { id } = await params;
  const { error: dbError } = await db!.from("jobs").delete().eq("id", id);
  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });
  return NextResponse.json({ success: true });
}