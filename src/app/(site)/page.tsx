import { BoardsSection } from "@/components/site/boards/boards-section";
import { CompareSection } from "@/components/site/compare";
import { EndSection } from "@/components/site/end";
import { FaqSection } from "@/components/site/faq";
import { FeedSection } from "@/components/site/feed/feed-section";
import { Footer } from "@/components/site/footer";
import { Hero } from "@/components/site/hero/hero";
import { HowSection } from "@/components/site/how";
import { Nav } from "@/components/site/nav";
import { ScreensSection } from "@/components/site/screens/screens-section";
import { SelfHostSection } from "@/components/site/selfhost";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <FeedSection />
        <BoardsSection />
        <ScreensSection />
        <HowSection />
        <CompareSection />
        <SelfHostSection />
        <FaqSection />
        <EndSection />
      </main>
      <Footer />
    </>
  );
}
