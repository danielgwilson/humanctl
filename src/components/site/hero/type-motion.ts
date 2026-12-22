// Sample the outgoing glyphs once. Only the small scatter layer is drawn on
// canvas. The new headline is real, selectable text throughout the change.
function dissolve(button: HTMLElement, old: readonly string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = button.clientWidth + 32;
  canvas.height = button.clientHeight + 32;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const font = getComputedStyle(button);
  ctx.font = [font.fontWeight, font.fontSize, font.fontFamily].join(" ");
  ctx.letterSpacing = font.letterSpacing;
  ctx.textBaseline = "middle";
  ctx.fillStyle = font.color;
  old.forEach((text, i) => ctx.fillText(text, 16, 16 + (i + 0.54) * parseFloat(font.lineHeight)));
  const { width, height } = canvas;
  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, width, height).data;
  } catch {
    return; // Some browsers disallow reading canvas data. Use the plain fade.
  }
  const dots: { x: number; y: number; dx: number; dy: number }[] = [];
  const step = width > 480 ? 4 : 3;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (pixels[(y * width + x) * 4 + 3] > 128) {
        dots.push({ x, y, dx: Math.random() * 22 - 6, dy: Math.random() * 22 - 15 });
      }
    }
  }
  canvas.setAttribute("aria-hidden", "true");
  button.append(canvas);
  const start = performance.now();
  let frame = 0;
  const draw = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / 250));
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = 0.55 * (1 - t) ** 2;
    const size = step * (1 - t * 0.8);
    for (const { x, y, dx, dy } of dots) ctx.fillRect(x + dx * t, y + dy * t, size, size);
    if (t < 1) frame = requestAnimationFrame(draw);
    else canvas.remove();
  };
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
}

const effects = ["flap", "dissolve", "lift", "wipe", "focus"] as const;

export function transition(button: HTMLElement, old: readonly string[], turn: number) {
  const effect = effects[turn % effects.length];
  const animations: Animation[] = [];
  const layers: HTMLElement[] = [];
  const lines = [...button.querySelectorAll("span")];
  if (!button.animate) return;
  const stop = effect === "dissolve" ? dissolve(button, old) : undefined;
  const animate = (el: HTMLElement, frames: Keyframe[], duration: number, delay: number) => {
    animations.push(el.animate(frames, { duration, delay, fill: "both", easing: "cubic-bezier(.23,.72,.22,1)" }));
  };
  lines.forEach((line, i) => {
    const delay = i * 60;
    if (effect === "flap") {
      // The upper leaf folds down over the old lower leaf, revealing the new line.
      const leaf = (text: string, top: boolean) => {
        const layer = document.createElement("span");
        layer.textContent = text;
        layer.setAttribute("aria-hidden", "true");
        Object.assign(layer.style, { position: "absolute", left: "0", top: i * 50 + "%", width: "100%",
          background: "var(--page)", clipPath: top ? "inset(-8% 0 50%)" : "inset(50% 0 -10%)" });
        button.append(layer);
        layers.push(layer);
        return layer;
      };
      const flat = { transform: "perspective(600px) rotateX(0)" };
      animate(leaf(old[i], false), [{ opacity: 1 }, { opacity: 0 }], 80, delay + 220);
      animate(leaf(old[i], true), [flat, { transform: "perspective(600px) rotateX(-90deg)" }], 180, delay);
      animate(leaf(line.textContent ?? "", false), [{ transform: "perspective(600px) rotateX(90deg)" }, flat], 260, delay + 160);
    } else if (effect === "dissolve") {
      // Keep the next line legible beneath the outgoing dots.
      animate(line, [{ opacity: 0.32 }, { opacity: 1 }], 250, 0);
    } else if (effect === "wipe") {
      animate(line, [{ clipPath: "inset(-10% 100% -10% 0)" }, { clipPath: "inset(-10% 0 -10% 0)" }], 400, delay);
    } else {
      const from = effect === "focus" ? { filter: "blur(5px)" } : { transform: "translateY(.26em)" };
      animate(line, [{ ...from, opacity: 0 }, { opacity: 1, transform: "none", filter: "none" }], 370, delay);
    }
  });
  const clear = () => {
    stop?.();
    layers.forEach((el) => el.remove());
    animations.forEach((animation) => animation.cancel());
  };
  void Promise.all(animations.map((a) => a.finished)).then(clear, () => {});
  return clear;
}
