# lytro-webgpu

Open Lytro Illum light field photos in the browser. Files never leave your machine.

    docker compose up --build

then open <http://localhost:5173>.

    docker compose run --rm dev npm test
    docker compose run --rm dev npm run typecheck

To run the tests against your own files too, copy `.env.example` to `.env`
and point `LYTRO_DATA` at them. Don't commit camera files.

## Status

- [x] Docker tooling
- [x] Open `.LFP`/`.LFR`: metadata, thumbnail, Lytro's focal stack and depth map
- [x] Match a shot to its white image in a `caldata-*.tar`
- [x] Show the white image and the developed raw on the GPU
- [ ] Microlens grid fit and light field decode (Rust/WASM + WebGPU)
- [ ] Refocus, aperture and viewpoint controls, export

Original (first generation) Lytro files are not supported.

## License

AGPL-3.0-or-later, see [LICENSE](LICENSE).
The container reader follows [lfp-viewer](https://github.com/bkerley/lfp-viewer).
