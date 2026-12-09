export type ProfileTheme = { id: string; name: string; background: string; accent: string };
export const FREE_PROFILE_THEMES: ProfileTheme[] = [
  { id: "midnight", name: "Midnight", background: "linear-gradient(145deg,#11182d 0%,#191b36 52%,#10172a 100%)", accent: "#a99bd8" },
  { id: "ocean-glass", name: "Ocean Glass", background: "linear-gradient(145deg,#10232d 0%,#173544 55%,#101d2a 100%)", accent: "#91c4cb" },
  { id: "velvet-dusk", name: "Velvet Dusk", background: "linear-gradient(145deg,#21172c 0%,#30213b 55%,#171426 100%)", accent: "#c3a5d2" },
  { id: "royal-gold", name: "Royal Gold", background: "linear-gradient(145deg,#201d2b 0%,#343044 55%,#191827 100%)", accent: "#d9c18a" },
  { id: "lavender-mist", name: "Lavender Mist", background: "linear-gradient(145deg,#211f35 0%,#34304b 55%,#1b1b30 100%)", accent: "#c3b5df" },
  { id: "emerald-whisper", name: "Emerald Whisper", background: "linear-gradient(145deg,#142721 0%,#1c3932 55%,#14221f 100%)", accent: "#a2c2ad" },
  { id: "silver-cloud", name: "Silver Cloud", background: "linear-gradient(145deg,#202637 0%,#30384a 55%,#1a2232 100%)", accent: "#c1c9d6" },
  { id: "rosewood", name: "Rosewood", background: "linear-gradient(145deg,#2a1d2a 0%,#3b2937 55%,#211925 100%)", accent: "#d2aebc" },
  { id: "arctic-pearl", name: "Arctic Pearl", background: "linear-gradient(145deg,#172633 0%,#253a48 55%,#16222f 100%)", accent: "#b8d0d9" },
  { id: "quiet-sunset", name: "Quiet Sunset", background: "linear-gradient(145deg,#2a202b 0%,#49313a 55%,#211c2a 100%)", accent: "#d6b5a0" },
  { id: "blue-hour", name: "Blue Hour", background: "linear-gradient(145deg,#121d35 0%,#203454 55%,#121a2e 100%)", accent: "#a8bddc" },
  { id: "soft-sand", name: "Soft Sand", background: "linear-gradient(145deg,#29272a 0%,#403a3a 55%,#242329 100%)", accent: "#d4c1a6" },
  { id: "plum-shadow", name: "Plum Shadow", background: "linear-gradient(145deg,#241a30 0%,#352542 55%,#1c1728 100%)", accent: "#c3a6d1" },
  { id: "sage-garden", name: "Sage Garden", background: "linear-gradient(145deg,#1b2926 0%,#2c3c35 55%,#18231f 100%)", accent: "#b4c4a9" },
  { id: "moonlit-lake", name: "Moonlit Lake", background: "linear-gradient(145deg,#182431 0%,#233747 55%,#151f2b 100%)", accent: "#a8c0d0" },
  { id: "warm-stone", name: "Warm Stone", background: "linear-gradient(145deg,#292526 0%,#3c3433 55%,#211e20 100%)", accent: "#cdb9a8" },
  { id: "violet-haze", name: "Violet Haze", background: "linear-gradient(145deg,#211d35 0%,#302b49 55%,#1a1a30 100%)", accent: "#b9addb" },
  { id: "frosted-blue", name: "Frosted Blue", background: "linear-gradient(145deg,#192633 0%,#2b3b4b 55%,#18222e 100%)", accent: "#b5c9d7" },
  { id: "copper-dusk", name: "Copper Dusk", background: "linear-gradient(145deg,#2a2225 0%,#423331 55%,#211d22 100%)", accent: "#d1ad98" },
  { id: "cloud-nine", name: "Cloud Nine", background: "linear-gradient(145deg,#222637 0%,#33384a 55%,#1d2232 100%)", accent: "#c1c6db" }
];
export const PREMIUM_LIVE_THEMES = [
  { id: "slow-aurora", name: "Quiet Aurora", background: "linear-gradient(120deg,#162b36,#292541,#1c3440)" },
  { id: "drifting-stars", name: "Drifting Stars", background: "linear-gradient(120deg,#11182c,#27223b,#11182c)" },
  { id: "soft-tides", name: "Soft Tides", background: "linear-gradient(120deg,#142b34,#1c3b43,#172536)" },
  { id: "golden-drift", name: "Golden Drift", background: "linear-gradient(120deg,#28232b,#3a3336,#252332)" }
] as const;
export function getProfileTheme(themeId: string): ProfileTheme {
  return FREE_PROFILE_THEMES.find(theme => theme.id === themeId) ?? FREE_PROFILE_THEMES[0];
}
