import { BoardsSection } from "@/components/site/boards/boards-section";
import { FeedSection } from "@/components/site/feed/feed-section";
import { Footer } from "@/components/site/footer";
import { Hero } from "@/components/site/hero/hero";
import { Nav } from "@/components/site/nav";
import { ScreensSection } from "@/components/site/screens/screens-section";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <FeedSection />
        <BoardsSection />
        <ScreensSection />
      </main>
      <Footer />
    </>
  );
}
