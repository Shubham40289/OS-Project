function hashSeed(value) {
  return [...value].reduce((acc, char, index) => acc + char.charCodeAt(0) * (index + 1), 7);
}

export function renderQRCode(container, value) {
  if (!container) return;

  const size = 21;
  const cell = 7;
  const seed = hashSeed(value);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${size * cell} ${size * cell}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `QR code for ${value}`);
  svg.style.width = "160px";
  svg.style.height = "160px";
  svg.style.background = "#fff";
  svg.style.padding = "12px";
  svg.style.borderRadius = "18px";

  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("width", `${size * cell}`);
  background.setAttribute("height", `${size * cell}`);
  background.setAttribute("fill", "#ffffff");
  svg.appendChild(background);

  function drawFinder(startX, startY) {
    const rings = [
      { offset: 0, size: 7, fill: "#111827" },
      { offset: 1, size: 5, fill: "#ffffff" },
      { offset: 2, size: 3, fill: "#111827" },
    ];

    rings.forEach((ring) => {
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("x", `${(startX + ring.offset) * cell}`);
      rect.setAttribute("y", `${(startY + ring.offset) * cell}`);
      rect.setAttribute("width", `${ring.size * cell}`);
      rect.setAttribute("height", `${ring.size * cell}`);
      rect.setAttribute("fill", ring.fill);
      svg.appendChild(rect);
    });
  }

  drawFinder(0, 0);
  drawFinder(size - 7, 0);
  drawFinder(0, size - 7);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inFinder =
        (x < 7 && y < 7) ||
        (x >= size - 7 && y < 7) ||
        (x < 7 && y >= size - 7);

      if (inFinder) continue;

      const bit = ((x * y + seed + x * 3 + y * 5) % 7) < 3;
      if (!bit) continue;

      const module = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      module.setAttribute("x", `${x * cell}`);
      module.setAttribute("y", `${y * cell}`);
      module.setAttribute("width", `${cell}`);
      module.setAttribute("height", `${cell}`);
      module.setAttribute("rx", "1.4");
      module.setAttribute("fill", "#111827");
      svg.appendChild(module);
    }
  }

  container.innerHTML = "";
  container.appendChild(svg);
}
