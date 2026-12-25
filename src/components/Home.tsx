"use client";

// The front page: one game, and one link to everything behind it. Short on purpose: tests/words.test.ts fails if it grows.

import SellIt, { type SellerGame } from "./SellIt";

export default function Home({ game }: { game: SellerGame }) {
  return (
    <div className="home">
      <header className="top">
        <div className="wrap simple">
          <div className="brand">
            <b>JimatProof</b>
          </div>
          <a href="/details">How it works</a>
        </div>
      </header>
      <main className="wrap simple">
        <SellIt game={game}>
          <div className="pitch">
            <h1>
              This “power-saving” plug does nothing. <em>Can you sell it?</em>
            </h1>
          </div>
          <p className="source">AI-drawn scene, real meter readings.</p>
        </SellIt>
      </main>
    </div>
  );
}
