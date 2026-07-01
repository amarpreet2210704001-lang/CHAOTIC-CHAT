# ChaosChat — Fractional-Order Chaos Encrypted Messaging

Thesis ke fractional-order (Grünwald–Letnikov) chaotic master–slave synchronization
concept par based ek real 2-user messaging app. Text, image, aur voice — teeno
client ke browser mein hi chaos-cipher se encrypt hote hain; server sirf **ciphertext
relay + store** karta hai, kabhi plaintext nahi dekhta.

## Kaise kaam karta hai (thesis se real app tak)

| Thesis concept | Is app mein |
|---|---|
| Master transmitter chaotic system | Session ka pehla chaotic-trajectory generator (client-side JS) |
| Slave receiver, synchronized via feedback | Doosra client, **same shared secret key** se identical trajectory generate karta hai — physical sync channel ki jagah deterministic seed se turant "sync" |
| Fractional-order (GL) memory effect | RK4-integrated Lorenz-type base dynamics + GL-weighted history term (bounded, stable) |
| Chaotic masking (Objective 5) | Plaintext bytes ko chaotic keystream se XOR karke mask kiya jata hai — text, image, voice sab isi tarah |

**Important limitation (thesis defense mein mention karne layak):** real E2E messengers
(Signal, WhatsApp) mein key exchange Diffie-Hellman/X3DH se automatic hota hai. Yahan
demo ke liye dono users ko ek **shared secret passphrase manually agree** karna padta
hai (jaise verbally ya kisi aur secure channel se bata dena) — ye MVP simplification hai,
production version ke liye future work mein DH key exchange add kiya ja sakta hai.

## Local run

```bash
npm install
cp .env.example .env      # aur JWT_SECRET ko kisi random string se replace karo
npm start
```
Browser mein `http://localhost:3000` kholo. Do alag browser tabs (ya incognito) mein
do alag accounts bana ke test karo.

## Live internet pe deploy karna (Render — free tier, ~10 min)

1. **GitHub pe push karo**: is poore `chatapp` folder ko ek naye GitHub repo mein push karo
   (`.env` file push mat karo — `.gitignore` mein already excluded hai).
2. [render.com](https://render.com) pe jao → sign up/login (GitHub se ho sakta hai).
3. **New +** → **Web Service** → apna GitHub repo select karo.
4. Settings:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. **Environment** tab mein ek variable add karo:
   - `JWT_SECRET` = koi bhi lamba random string (e.g. `openssl rand -hex 32` se generate karo)
6. **Create Web Service** click karo. 2-3 min mein deploy ho jayega, aur tumhe ek live
   URL milega jaisे `https://chaoschat-xxxx.onrender.com`.
7. Ye URL kisi bhi do devices (phone/laptop, alag jagah se) pe kholo, dono apne accounts
   banaye, aur ek dusre ko chat request bhej sakte hain.

**Note:** Free tier pe Render server 15 min inactivity ke baad "sleep" ho jata hai —
pehla request thoda slow (cold start ~30s) hoga, phir normal speed.

### Railway alternative (same idea)
1. [railway.app](https://railway.app) → New Project → Deploy from GitHub repo.
2. Variables mein `JWT_SECRET` add karo.
3. Railway apne aap `npm install` + `npm start` detect kar lega. Deploy hote hi live URL milega.

### Mobile pe "app jaisa" install karna (PWA)
Deploy hone ke baad live URL ko mobile browser (Chrome/Safari) mein kholo →
"Add to Home Screen" karo. Icon home screen pe aa jayega, full-screen app jaisa khulega
(koi app store submission ki zaroorat nahi).

## Data storage
Demo ke liye messages aur users `data/users.json` aur `data/messages.json` mein store
hote hain (koi native database dependency nahi — isliye free-tier deploy bina kisi
hassle ke ho jata hai). **Note:** Render/Railway free tier pe disk ephemeral hota hai —
redeploy pe data reset ho sakta hai. Production ke liye Postgres/MongoDB add karna
better hoga (future work).

## Security notes (thesis discussion ke liye)
- Server **kabhi plaintext nahi dekhta** — sirf chaos-cipher ciphertext relay/store karta hai.
- Chaos-keystream cipher cryptographically thesis ke fractional-order chaotic system
  par based hai, standard AES jaisa audited nahi hai — ye ek **research/demo cipher**
  hai jo thesis ke concept ko practically dikhata hai, production-grade security claim
  nahi hai.
- Shared secret key manual exchange se aata hai (out-of-band) — isko automate karna
  (DH key exchange) natural next step hai.
