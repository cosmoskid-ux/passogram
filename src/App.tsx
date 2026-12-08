import { useState } from "react";
import {
  Compass, Heart, House, MessageCircle, MoreHorizontal, Plus,
  Search, Send, Share2, UserRound, Video, Volume2
} from "lucide-react";

type Profile = {
  name: string;
  initials: string;
  tone: string;
  online?: boolean;
  spotlight?: boolean;
};

const profiles: Profile[] = [
  { name: "Your profile", initials: "Y", tone: "violet", spotlight: false },
  { name: "Amara", initials: "A", tone: "rose", online: true, spotlight: true },
  { name: "Nia", initials: "N", tone: "blue", online: true },
  { name: "Kai", initials: "K", tone: "gold", online: true, spotlight: true },
  { name: "Mika", initials: "M", tone: "green", spotlight: true },
  { name: "Eli", initials: "E", tone: "plum" }
];

const posts = [
  {
    id: "post-one",
    name: "Amara",
    handle: "@amara",
    initials: "A",
    tone: "rose",
    location: "Golden hour",
    image: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=1400&q=85",
    alt: "Warm golden sunlight over a peaceful landscape",
    caption: "A little pause to take it all in. ✨",
    track: "Soft Horizons · Passogram library"
  },
  {
    id: "post-two",
    name: "Kai",
    handle: "@kai",
    initials: "K",
    tone: "gold",
    location: "Out exploring",
    image: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1400&q=85",
    alt: "A wide scenic mountain landscape",
    caption: "Somewhere new, and exactly where I need to be.",
    track: "Open Skies · Passogram library"
  }
];

const navigation = [
  { label: "Home", icon: House },
  { label: "Reels", icon: Video },
  { label: "Discover", icon: Compass },
  { label: "Create", icon: Plus },
  { label: "Messages", icon: MessageCircle },
  { label: "My Page", icon: UserRound }
];

function Avatar({ profile, large = false }: { profile: Pick<Profile, "initials" | "tone">; large?: boolean }) {
  return <span className={`avatar avatar-${profile.tone} ${large ? "avatar-large" : ""}`}>{profile.initials}</span>;
}

export default function App() {
  const [liked, setLiked] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("Home");
  const [searchOpen, setSearchOpen] = useState(false);

  function toggleLike(id: string) {
    setLiked(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/passogram/" aria-label="Passogram home">Passogram</a>
        <div className="top-actions">
          {searchOpen && <input className="search-input" autoFocus placeholder="Search people and posts" aria-label="Search people and posts" />}
          <button className={`icon-button ${searchOpen ? "icon-button-selected" : ""}`} type="button" aria-label="Search" onClick={() => setSearchOpen(value => !value)}><Search size={21} /></button>
        </div>
      </header>

      <section className="profiles-section" aria-label="Profiles">
        <div className="section-kicker">YOUR PEOPLE</div>
        <div className="profile-strip">
          {profiles.map((profile, index) => (
            <button className="profile-item" type="button" key={profile.name} aria-label={profile.name}>
              <span className="profile-frame">
                <Avatar profile={profile} large />
                {profile.online && <span className="online-dot" aria-label="Online" />}
                {profile.spotlight && <span className="spotlight-star" aria-label="Spotlight active">★</span>}
                {index === 0 && <span className="add-profile-mark"><Plus size={13} /></span>}
              </span>
              <span className="profile-name">{profile.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="feed-section" aria-label="Your feed">
        <div className="feed-heading">
          <div>
            <div className="section-kicker">A LITTLE OF YOUR UNIVERSE</div>
            <h1>Your feed</h1>
          </div>
          <button className="subtle-button" type="button" aria-label="More feed options"><MoreHorizontal size={21} /></button>
        </div>

        <div className="posts-list">
          {posts.map(post => (
            <article className="post-card" key={post.id}>
              <div className="post-author">
                <Avatar profile={post} />
                <div className="author-copy">
                  <strong>{post.name}</strong>
                  <span>{post.handle} · {post.location}</span>
                </div>
                <button className="icon-button post-more" type="button" aria-label={`More options for ${post.name}'s post`}><MoreHorizontal size={21} /></button>
              </div>
              <div className="post-media">
                <img src={post.image} alt={post.alt} loading="lazy" />
                <button className="sound-control" type="button" aria-label="Sound is off"><Volume2 size={17} /></button>
                <div className="media-caption">
                  <p>{post.caption}</p>
                  <span>♫ {post.track}</span>
                </div>
              </div>
              <div className="post-actions">
                <div className="post-actions-left">
                  <button className={`action-button ${liked.includes(post.id) ? "liked" : ""}`} type="button" onClick={() => toggleLike(post.id)} aria-label={liked.includes(post.id) ? "Unlike post" : "Like post"}><Heart size={22} fill={liked.includes(post.id) ? "currentColor" : "none"} /></button>
                  <button className="action-button" type="button" aria-label="Comments"><MessageCircle size={22} /></button>
                  <button className="action-button" type="button" aria-label="Share post"><Send size={21} /></button>
                </div>
                <button className="action-button" type="button" aria-label="More sharing options"><Share2 size={20} /></button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <nav className="dock" aria-label="Main navigation">
        {navigation.map(({ label, icon: Icon }) => (
          <button className={activeTab === label ? "dock-item active" : "dock-item"} key={label} type="button" aria-label={label} onClick={() => setActiveTab(label)}>
            <Icon size={20} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
