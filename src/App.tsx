import { Compass, House, MessageCircle, Plus, UserRound, Video } from "lucide-react";

const navigation = [
  { label: "Home", icon: House },
  { label: "Reels", icon: Video },
  { label: "Discover", icon: Compass },
  { label: "Create", icon: Plus },
  { label: "Messages", icon: MessageCircle },
  { label: "My Page", icon: UserRound }
];

export default function App() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Passogram home">passogram<span>✦</span></a>
        <button className="avatar-button" aria-label="Open profile">P</button>
      </header>

      <section className="welcome-panel">
        <p className="eyebrow">YOUR SOCIAL UNIVERSE</p>
        <h1>Welcome to <span>Passogram.</span></h1>
        <p className="welcome-copy">A place to share your moments, discover new voices, and stay close to your people.</p>
        <button className="primary-action" type="button">Create your first post <Plus size={17} /></button>
      </section>

      <section className="feed-heading" aria-label="Feed heading">
        <div>
          <p className="eyebrow">THE COMMUNITY</p>
          <h2>Your feed</h2>
        </div>
        <span className="feed-status">A fresh start</span>
      </section>

      <section className="empty-feed">
        <div className="empty-orbit" aria-hidden="true"><MessageCircle size={27} /></div>
        <h3>Your next story starts here</h3>
        <p>When people you follow share something, it will appear here.</p>
      </section>

      <nav className="dock" aria-label="Main navigation">
        {navigation.map(({ label, icon: Icon }) => (
          <button className={label === "Home" ? "dock-item active" : "dock-item"} key={label} type="button" aria-label={label}>
            <Icon size={20} strokeWidth={1.8} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
