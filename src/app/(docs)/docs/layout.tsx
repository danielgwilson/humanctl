import { DocsHeader } from "../_components/header";
import { Sidebar } from "../_components/sidebar";
import { navGroups } from "../_lib/source";

export default function DocsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <a className="d-skip" href="#content">
        Skip to the page
      </a>
      <DocsHeader />
      <div className="d-frame">
        <aside className="d-aside">
          <Sidebar groups={navGroups()} />
        </aside>
        <main id="content" className="d-main">
          {children}
        </main>
      </div>
    </>
  );
}
