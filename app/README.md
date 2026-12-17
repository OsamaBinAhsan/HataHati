# HataHati app (Android, Expo / React Native)

See `../BUILD-GUIDE.md` for how to build and install it.

- `App.tsx`: tabs (Walk, Rewards, Me)
- `src/useWalk.ts`: the walk: ad, session, step windows, ad, credit
- `src/ads.ts`: AdMob rewarded ads with server-side verification (nonce in `custom_data`)
- `src/health.ts`: steps from Health Connect (aggregate total plus recording method)
- `src/geo.ts`: distance and speed from GPS (the route never leaves the phone)
- `src/api.ts`: API client with refresh-token rotation
- Check: `npx tsc --noEmit`
