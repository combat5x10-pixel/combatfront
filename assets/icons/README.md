# Commander app icon

`commander-original.png` is the unmodified 1254 × 1254 image from the first
«Командир» concept in the 30 September 2026 icon comparison. It was restored
from «Командир у шоломі з гарнітурою.png» and selected by the user on
12 October 2026.

The exported images in `public/` use Lanczos resizing, without repainting:

- `icon-commander-192.png` and `icon-commander-512.png`: full square portrait.
- `apple-touch-icon-commander.png`: full square portrait at 180 × 180.
- `favicon.ico`: 16 × 16, 32 × 32, and 48 × 48 images.
- `icon-commander-maskable-512.png`: portrait resized to 410 × 410 and
  centered in a 512 × 512 canvas with a dark brown (`#422e1e`) 51-pixel margin,
  keeping the face and headset inside the central maskable safe area.

The manifest and Apple links use new filenames so installed clients can
distinguish the new design from cached placeholders. The existing
`icon-192.png` and `icon-512.png` paths contain identical new exports for
clients that still have the previous manifest. The full-resolution source
stays outside `public/` so it is not added to the offline download.
