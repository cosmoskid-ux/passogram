import { supabase } from "../lib/supabase";
import type { MusicTrack, PassogramMusicSurface } from "./musicCatalog";

/**
 * Provider adapters are discovery/catalogue backends only.
 *
 * Every returned item must already be represented by a Passogram-owned
 * music_tracks row with approved status and explicit permitted_uses. A
 * provider adapter must never return a raw third-party URL as a playable
 * track: publishing always uses the canonical Passogram track ID.
 */
export type MusicCatalogProvider = {
  id: string;
  searchApprovedTracks: (
    query: string,
    surface?: PassogramMusicSurface
  ) => Promise<MusicTrack[]>;
};

const providers = new Map<string, MusicCatalogProvider>();
const DEFAULT_PROVIDER_ID = "passogram-library";
let activeProviderId = DEFAULT_PROVIDER_ID;

const passogramLibraryProvider: MusicCatalogProvider = {
  id: DEFAULT_PROVIDER_ID,
  async searchApprovedTracks(query = "", surface) {
    let request = supabase
      .from("music_tracks")
      .select("id,title,artist_name,duration_seconds,audio_url,preview_url,artwork_url,attribution_text,license_name,license_url,permitted_uses")
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(60);

    if (query.trim()) {
      const escaped = query.trim()
        .replace(/[^\\p{L}\\p{N}\\s-]/gu, " ")
        .replace(/\\s+/g, " ")
        .trim();
      request = request.or(`title.ilike.%${escaped}%,artist_name.ilike.%${escaped}%`);
    }

    const { data, error } = await request;
    if (error) throw error;

    return ((data ?? []) as MusicTrack[]).filter(track =>
      !surface || track.permitted_uses.includes(surface)
    );
  }
};

providers.set(passogramLibraryProvider.id, passogramLibraryProvider);

/** Register a provider adapter without changing the content/attachment API. */
export function registerMusicCatalogProvider(provider: MusicCatalogProvider) {
  if (!provider.id.trim()) throw new Error("A music provider must have an ID.");
  providers.set(provider.id, provider);
}

/** Select only a registered provider. Unknown providers never replace the active one. */
export function selectMusicCatalogProvider(providerId: string): boolean {
  if (!providers.has(providerId)) return false;
  activeProviderId = providerId;
  return true;
}

export function getActiveMusicCatalogProviderId() {
  return activeProviderId;
}

export function searchMusicCatalog(
  query = "",
  surface?: PassogramMusicSurface
): Promise<MusicTrack[]> {
  const provider = providers.get(activeProviderId);
  if (!provider) {
    // Fail closed to the Passogram-owned catalogue if a provider is removed.
    activeProviderId = DEFAULT_PROVIDER_ID;
    const fallback = providers.get(DEFAULT_PROVIDER_ID);
    if (!fallback) throw new Error("Passogram's music catalogue is unavailable.");
    return fallback.searchApprovedTracks(query, surface);
  }
  return provider.searchApprovedTracks(query, surface);
}
