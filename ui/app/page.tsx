import Link from "next/link";
import Icon from "@/components/Icon";

export default function Home() {
  return (
    <>
      <main className="page-content">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">CREATE · EXPLORE · SHARE</p>
            <h1>Turn anything<br />into a <em>sticker.</em></h1>
            <p className="hero-description">
              Create, edit and share stickers with the StickerLab community. Turn one idea into a pack of 16 in seconds.
            </p>
            <div className="hero-buttons">
              <Link className="button button-primary button-large" href="/create">
                Create Sticker <Icon name="i-arrow" />
              </Link>
              <button className="button button-secondary button-large" type="button" data-soon="Explore is not available in this demo yet.">
                Explore Gallery
              </button>
            </div>
            <div className="hero-proof">
              <span className="proof-avatars"><i>🐼</i><i>🐸</i><i>🐱</i></span>
              <span><b>Made for your imagination</b><small>One prompt. Sixteen stickers.</small></span>
            </div>
          </div>
          <div className="hero-visual" aria-label="Colorful sticker examples">
            <div className="hero-blob" />
            <span className="hero-spark spark-one">✦</span>
            <span className="hero-spark spark-two">✳</span>
            <div className="demo-sticker demo-one"><span>🐼</span><b>STAY COOL</b></div>
            <div className="demo-sticker demo-two"><span>🌵</span><b>GOOD VIBES</b></div>
            <div className="demo-sticker demo-three"><span>😺</span><b>HELLO!</b></div>
            <div className="hero-note">
              <Icon name="i-create" />
              <span><b>AI magic</b><small>Made by you</small></span>
            </div>
          </div>
        </section>

        <section className="studio-section" aria-labelledby="studioTitle">
          <div className="section-heading">
            <div>
              <p className="eyebrow purple">YOUR CREATIVE SPACE</p>
              <h2 id="studioTitle">What will you make today?</h2>
            </div>
          </div>
          <div className="studio-grid">
            <Link className="studio-card" href="/create">
              <span className="studio-icon purple-icon"><Icon name="i-create" /></span>
              <span className="studio-arrow"><Icon name="i-arrow" /></span>
              <b>Creation Studio</b>
              <p>Turn images or text into stickers.</p>
            </Link>
            <button className="studio-card" type="button" data-soon="Editing Studio is not available in this demo yet.">
              <span className="studio-icon pink-icon"><Icon name="i-edit" /></span>
              <span className="studio-arrow"><Icon name="i-arrow" /></span>
              <b>Editing Studio</b>
              <p>Customize with powerful tools.</p>
            </button>
            <button className="studio-card" type="button" data-soon="My Gallery is not available in this demo yet.">
              <span className="studio-icon green-icon"><Icon name="i-folder" /></span>
              <span className="studio-arrow"><Icon name="i-arrow" /></span>
              <b>User Gallery</b>
              <p>Showcase your creations.</p>
            </button>
            <button className="studio-card" type="button" data-soon="The public gallery is not available in this demo yet.">
              <span className="studio-icon orange-icon"><Icon name="i-users" /></span>
              <span className="studio-arrow"><Icon name="i-arrow" /></span>
              <b>Public Gallery</b>
              <p>Discover amazing stickers.</p>
            </button>
          </div>
        </section>

        <section className="trending-section" aria-labelledby="trendingTitle">
          <div className="section-heading inline-heading">
            <div>
              <p className="eyebrow purple">FRESH FROM THE COMMUNITY</p>
              <h2 id="trendingTitle">Trending Stickers</h2>
            </div>
            <button className="text-link" type="button" data-soon="Explore is not available in this demo yet.">
              View all <span>→</span>
            </button>
          </div>
          <div className="trending-grid">
            {[
              { art: "art-lilac", emoji: "🐸", text: "PEACE", handle: "@frogfriend", likes: "♡ 9.8K" },
              { art: "art-peach", emoji: "👻", text: "BOO!", handle: "@ghostclub", likes: "♡ 11.2K" },
              { art: "art-green", emoji: "🌵", text: "GOOD VIBES", handle: "@plantpal", likes: "♡ 14.7K" },
              { art: "art-blue", emoji: "🐳", text: "BE KIND", handle: "@oceanart", likes: "♡ 8.3K" },
              { art: "art-yellow", emoji: "🐥", text: "YOU GOT THIS", handle: "@happybird", likes: "♡ 6.1K" },
            ].map((item) => (
              <button
                className="trend-card"
                type="button"
                data-soon="Sticker previews are not available in this demo."
                key={item.handle}
              >
                <span className={`trend-art ${item.art}`}>{item.emoji}<small>{item.text}</small></span>
                <span className="trend-meta">
                  <span className="trend-user"><i>{item.emoji}</i><b>{item.handle}</b></span>
                  <span>{item.likes}</span>
                </span>
              </button>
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
