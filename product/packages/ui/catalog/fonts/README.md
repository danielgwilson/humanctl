# Catalog fonts

The faces Chrome draws the catalog with on Linux, vendored so the shots do not depend on what a machine has installed. A Mac or an iPhone reaches its own SF Pro and SF Mono first in the token stacks and never loads these.

| File | Source | License |
|---|---|---|
| `InterVariable.ttf` | Inter 4.1 (version 4.001, git-9221beed3) | SIL OFL 1.1, `InterVariable-LICENSE.txt` |
| `DejaVuSansMono.ttf`, `DejaVuSansMono-Bold.ttf` | DejaVu 2.37, Ubuntu's fonts-dejavu-core (Chrome's `monospace` here) | Bitstream Vera license with public domain changes, `DejaVuSansMono-LICENSE.txt` |
| `NotoColorEmoji-subset.ttf` | Noto Color Emoji 2.047, cut with fonttools 4.55.3 to the emoji the fixtures use: today's Tapback set (U+2764, U+FE0F, U+1F44D, U+1F44E, U+1F602, U+203C, U+2753) | SIL OFL 1.1, `NotoColorEmoji-LICENSE.txt` |

`catalog/catalog.css` names them: Inter as "Inter Variable", the mono pair as "Menlo" (in the token mono stack after ui-monospace and SF Mono, so a Mac never reaches it), and the emoji subset as more "Inter Variable" faces limited by unicode-range. A new emoji in a fixture needs a new cut: `pyftsubset NotoColorEmoji.ttf --unicodes=<list> --layout-features='*'`.
