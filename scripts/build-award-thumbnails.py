"""Reproducible UI-only derivatives. Requires Pillow; originals remain untouched."""
from pathlib import Path
from hashlib import sha256
import json
from PIL import Image
ROOT = Path(__file__).resolve().parents[1]
# Full-size originals are source art only; the client receives the thumbnails.
BASE = ROOT / 'assets/campaign-awards'
TARGET = ROOT / 'src/assets/campaign/awards/thumbnails'
TARGET.mkdir(exist_ok=True)
manifest = {'version': 1, 'sourceCrop': [620, 240, 1300, 1040],
    'method': 'Pillow LANCZOS; WebP quality 90; alpha preserved',
    'sourcePolicy': 'Originals retained unchanged; attribution is in src/ui/campaignAwards.ts', 'items': []}
for source in sorted(BASE.glob('*.webp')):
    with Image.open(source) as image:
        image.load()
        assert image.size == (1920, 1080), f'Unexpected original dimensions: {source}'
        crop = image.crop(tuple(manifest['sourceCrop']))
        for dpr in (1, 2, 3):
            target = TARGET / f'{source.stem}@{dpr}x.webp'
            size = (92 * dpr, round(92 * dpr * 800 / 680))
            crop.resize(size, Image.Resampling.LANCZOS).save(target, 'WEBP', quality=90, method=6)
            with Image.open(target) as derivative:
                derivative.load()
                assert derivative.size == size
                assert ('A' in image.getbands()) == ('A' in derivative.getbands())
            content = target.read_bytes()
            manifest['items'].append({'path': str(target.relative_to(ROOT)), 'source': str(source.relative_to(ROOT)),
                'sourceSha256': sha256(source.read_bytes()).hexdigest(), 'dpr': dpr, 'size': list(size),
                'sha256': sha256(content).hexdigest(), 'bytes': len(content)})
(TARGET / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
print(f'Validated {len(manifest["items"])} derivatives; {sum(i["bytes"] for i in manifest["items"])} bytes total.')
