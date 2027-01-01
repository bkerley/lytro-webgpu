# lytro-webgpu

Open Lytro Illum light field photos in the browser. Files never leave your machine.

    docker compose up --build

then open <http://localhost:5173>.

The page reloads itself on TypeScript, CSS, HTML and shader changes (you will
need to drop your files again).

    docker compose run --rm dev npm test
    docker compose run --rm dev npm run typecheck

To run the tests against your own files too, copy `.env.example` to `.env`
and point `LYTRO_DATA` at them. Don't commit camera files.

## Deploying

Pushing to `main` publishes to GitHub Pages (`.github/workflows/pages.yml`),
once the repository's Pages source is set to GitHub Actions.

## Status

- [x] Docker tooling
- [x] Open `.LFP`/`.LFR`: metadata, thumbnail, Lytro's focal stack and depth map
- [x] Match a shot to its white image in a `caldata-*.tar`
- [x] Show the white image and the developed raw on the GPU
- [x] Microlens grid fit (in a worker) and light field decode (WebGPU)
- [x] Refocus, f-number aperture and viewpoint controls, PNG export
- [x] Exposure, contrast, highlights, shadows, whites and blacks
- [x] Hot pixel correction, from the list in the caldata
- [x] Click to focus, drag to tilt the focal plane, and inspect pixels
- [x] Depth map, measured in the background
- [x] 3D point cloud of the depth, showing the focal plane
- [ ] Batch processing, lens aberration correction

Original (first generation) Lytro files are not supported.

## License

AGPL-3.0-or-later, see [LICENSE](LICENSE).
The refocusing is the shift-and-add method of Ren Ng's thesis, *Digital Light
Field Photography* (2006). The container reader follows [lfp-viewer](https://github.com/bkerley/lfp-viewer).
