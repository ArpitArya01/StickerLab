import Link from "next/link";
import HeroSheet from "@/components/HeroSheet";
import Icon from "@/components/Icon";
import Magnetic from "@/components/Magnetic";


// Example stickers for the Trending row. They are samples, not real community posts,
// and the page says so. Each opens the Creation Studio with a matching idea.
const trending = [
  { art: "art-lilac", emoji: "🐸", label: "PEACE", handle: "@frogfriend", likes: "9.8K", prompt: "A calm frog making peace signs, 9 different moods" },
  { art: "art-peach", emoji: "👻", label: "BOO!", handle: "@ghostclub", likes: "11.2K", prompt: "A kawaii ghost with tiny arms and different spooky moods" },
  { art: "art-green", emoji: "🌵", label: "GOOD VIBES", handle: "@plantpal", likes: "14.7K", prompt: "A cheerful cactus sharing good-vibes messages" },
  { art: "art-blue", emoji: "🐳", label: "BE KIND", handle: "@oceanart", likes: "8.3K", prompt: "A friendly whale with kind words for a group chat" },
  { art: "art-yellow", emoji: "🐥", label: "YOU GOT THIS", handle: "@happybird", likes: "6.1K", prompt: "A tiny chick cheering you on with motivational phrases" },
];

export default function Home() {
  return (
    <>
      <main className="page-content">
        <section className="hero" aria-labelledby="heroTitle">
          <div className="hero-copy">
            <h1 id="heroTitle">Turn anything<br />into a sticker.</h1>
            <p className="hero-description">
              Describe an idea or upload a photo. StickerLab draws one sheet and cuts it into 9 stickers you can edit and download.
            </p>
            <div className="hero-buttons">
              <Magnetic>
                <Link className="button button-mat button-large" href="/create">
                  <Icon name="i-create" />
                  Create stickers
                </Link>
              </Magnetic>
              <Magnetic>
                <Link className="button button-mat-outline button-large" href="/editing">
                  Edit a sticker
                </Link>
              </Magnetic>
            </div>
            <p className="hero-note">Download each sticker as a PNG, the whole pack as a ZIP, or as a WhatsApp sticker pack.</p>
          </div>
          <div className="hero-visual">
            <HeroSheet />
          </div>
        </section>

        <section className="studio-section" aria-labelledby="studioTitle">
          <div className="section-heading">
            <p className="eyebrow">YOUR CREATIVE SPACE</p>
            <h2 className="section-title" id="studioTitle">What will you make today?</h2>
          </div>
          <div className="quick-grid">
            <Link className="quick-card tone-purple" href="/create">
              <span className="quick-icon"><Icon name="i-create" /></span>
              <span className="quick-text"><b>Creation Studio</b><small>Turn images or text into stickers.</small></span>
              <span className="quick-arrow"><Icon name="i-arrow" /></span>
            </Link>
            <Link className="quick-card tone-pink" href="/editing">
              <span className="quick-icon"><Icon name="i-edit" /></span>
              <span className="quick-text"><b>Editing Studio</b><small>Customize with powerful tools.</small></span>
              <span className="quick-arrow"><Icon name="i-arrow" /></span>
            </Link>
            <Link className="quick-card tone-green" href="/gallery">
              <span className="quick-icon"><Icon name="i-folder" /></span>
              <span className="quick-text"><b>User Gallery</b><small>Showcase your creations.</small></span>
              <span className="quick-arrow"><Icon name="i-arrow" /></span>
            </Link>
            <button className="quick-card tone-orange is-soon" type="button" data-soon="The public gallery is coming soon.">
              <span className="quick-icon"><Icon name="i-users" /></span>
              <span className="quick-text"><b>Public Gallery</b><small>Discover amazing stickers.</small></span>
              <span className="soon-tag">Soon</span>
            </button>
          </div>
        </section>

        <section className="trending-section" aria-labelledby="trendingTitle">
          <div className="section-heading inline-heading">
            <div>
              <p className="eyebrow">FRESH FROM THE COMMUNITY</p>
              <h2 className="section-title" id="trendingTitle">Trending Stickers</h2>
              <p className="section-intro">Example stickers until the public gallery opens. Pick one to make your own version.</p>
            </div>
            <button className="text-link view-all" type="button" data-soon="The public gallery is coming soon.">
              View all <Icon name="i-arrow" />
            </button>
          </div>
          <div className="trending-grid">
            {trending.map((item) => (
              <Link
                className="trend-card"
                href={`/create?prompt=${encodeURIComponent(item.prompt)}`}
                key={item.handle}
                aria-label={`${item.label} by ${item.handle}. Make your own version`}
              >
                <span className={`trend-art ${item.art}`} aria-hidden="true">
                  <span className="die-cut">{item.emoji}</span>
                  <small>{item.label}</small>
                </span>
                <span className="trend-meta" aria-hidden="true">
                  <span className="trend-user"><i>{item.emoji}</i><b>{item.handle}</b></span>
                  <span className="trend-likes"><Icon name="i-heart" />{item.likes}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <footer className="page-footer">
        <span>© 2026 StickerLab</span>
        <span>Create something worth sticking with.</span>
      </footer>
    </>
  );
}
