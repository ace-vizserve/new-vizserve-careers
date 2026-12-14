import { NextResponse } from "next/server";
import { createClient } from "@/lib/server";
import { createAdminClient } from "@/lib/server-admin";
import { hasAppAccess } from "@/lib/app-access";
import { CANDIDATE_BUCKET, toStoragePath } from "@/lib/candidate-files";

// Signed links last 5 minutes; the redirect itself is cached a bit less so a
// cached redirect never points at an expired link.
const SIGNED_URL_TTL_SECONDS = 300;
const REDIRECT_CACHE_SECONDS = 240;

/**
 * Redirects an ATS user to a short-lived signed URL for one of an
 * application's files. Same access rules as GET /api/applications:
 * the account needs app access, and a guest only gets applications that
 * were shared with them.
 */
export async function redirectToCandidateFile(
  applicationId: string,
  column: "resume_url" | "face_image_url",
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !hasAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profile?.role === "guest") {
    const { data: share } = await supabase
      .from("guest_shares")
      .select("application_id")
      .eq("guest_user_id", user.id)
      .eq("application_id", applicationId)
      .maybeSingle();
    if (!share) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Read the row with the viewer's own session so table RLS still applies.
  const { data: app } = await supabase
    .from("applications")
    .select("id, resume_url, face_image_url")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const path = toStoragePath(app[column]);
  if (!path) return NextResponse.json({ error: "No file" }, { status: 404 });

  // Sign with the service role so the bucket needs no read policy at all.
  const { data: signed, error } = await createAdminClient()
    .storage.from(CANDIDATE_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !signed?.signedUrl) {
    console.error(`[candidate-file] app ${applicationId} ${column}:`, error?.message);
    return NextResponse.json({ error: "File unavailable" }, { status: 404 });
  }

  const res = NextResponse.redirect(signed.signedUrl, 302);
  res.headers.set("Cache-Control", `private, max-age=${REDIRECT_CACHE_SECONDS}`);
  return res;
}
