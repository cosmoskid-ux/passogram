import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server configuration is incomplete." }, 503);

  const db = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data: pending, error: pendingError } = await db
    .from("incomplete_google_registrations")
    .select("user_id, started_at")
    .lte("started_at", cutoff)
    .order("started_at", { ascending: true })
    .limit(100);

  if (pendingError) {
    console.error("Could not load incomplete Google registrations:", pendingError);
    return json({ error: "Could not load pending registrations." }, 500);
  }

  const summary = { examined: 0, deleted: 0, preserved: 0, skipped: 0 };

  for (const registration of pending ?? []) {
    summary.examined += 1;
    const userId = String(registration.user_id);

    const { data: userResult, error: userError } = await db.auth.admin.getUserById(userId);
    if (userError || !userResult.user) {
      // A missing Auth user is already gone; remove any stale queue record.
      await db.from("incomplete_google_registrations").delete().eq("user_id", userId);
      continue;
    }

    const user = userResult.user;
    const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
    if (user.app_metadata?.provider !== "google" || !providers.includes("google")) {
      await db.from("incomplete_google_registrations").delete().eq("user_id", userId);
      summary.preserved += 1;
      continue;
    }

    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("username, full_name, avatar_url")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) {
      console.error("Could not verify profile completion:", userId, profileError);
      summary.skipped += 1;
      continue;
    }

    const profileComplete = Boolean(
      profile?.username?.trim() &&
      profile?.full_name?.trim() &&
      profile?.avatar_url?.trim()
    );
    const metadataComplete = user.user_metadata?.passogram_profile_setup_complete === true;

    if (profileComplete || metadataComplete) {
      await db.from("incomplete_google_registrations").delete().eq("user_id", userId);
      summary.preserved += 1;
      continue;
    }

    // Onboarding uploads only one avatar into this user's folder. Remove it
    // through the Storage API before deleting Auth, as Storage ownership blocks
    // Auth deletion and SQL deletion would orphan the underlying object.
    const { data: avatarFiles, error: avatarListError } = await db.storage
      .from("profile-avatars")
      .list(userId, { limit: 100 });

    if (avatarListError) {
      console.error("Could not inspect abandoned onboarding avatar:", userId, avatarListError);
      summary.skipped += 1;
      continue;
    }

    const avatarPaths = (avatarFiles ?? [])
      .filter(file => Boolean(file.id))
      .map(file => userId + "/" + file.name);

    if (avatarPaths.length) {
      const { error: avatarDeleteError } = await db.storage
        .from("profile-avatars")
        .remove(avatarPaths);
      if (avatarDeleteError) {
        console.error("Could not remove abandoned onboarding avatar:", userId, avatarDeleteError);
        summary.skipped += 1;
        continue;
      }
    }

    const { error: deleteError } = await db.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error("Could not delete expired incomplete Google registration:", userId, deleteError);
      summary.skipped += 1;
      continue;
    }

    summary.deleted += 1;
  }

  return json({ success: true, summary });
});
