# Mobile apps

Security, privacy, offline and release-quality rules for native and cross-platform mobile apps (Swift/SwiftUI, Kotlin/Compose, React Native, Flutter, .NET MAUI), organized by OWASP MASVS v2 control groups. Activated for `mobile-app` components; UI craft and accessibility come from the frontend pack.

## Storage and cryptography

### MOB-01 · MUST · Sensitive data is stored only in platform secure storage
- scope: @mobile-app
- verify: ci:mobile-sast, skill:security-review, review
- refs: OWASP MASVS v2 MASVS-STORAGE-1; OWASP MASTG
- tier: mvp
- when: archetype:mobile-app
- tags: storage, secrets

Tokens, credentials, keys and personal identifiers go in the iOS Keychain (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly` or stricter) or in Android Keystore-backed encryption (e.g., Tink with a Keystore master key); cross-platform via `expo-secure-store`, `react-native-keychain` or `flutter_secure_storage`. Never in `UserDefaults`, `SharedPreferences`, `AsyncStorage`, plain SQLite/Realm, files or logs. Local databases holding personal data are encrypted (SQLCipher, iOS Data Protection `NSFileProtectionComplete`). Exception: non-sensitive preferences and caches.

### MOB-02 · MUST · Sensitive data does not leak through logs, backups, snapshots, keyboards or the clipboard
- scope: @mobile-app
- verify: guard:pii-logging, guard:debug-artifacts, review
- refs: OWASP MASVS v2 MASVS-STORAGE-2; OWASP MASVS v2 MASVS-PLATFORM-3
- tier: commercial
- when: archetype:mobile-app
- tags: storage, privacy, leakage

Release builds strip debug logging; tokens, personal data and payloads never reach `print`, `NSLog`, `Log.d` or `console.log`. Exclude secrets and personal data from backups (`android:dataExtractionRules`, `isExcludedFromBackup`). Mask sensitive screens in the app switcher and block screenshots where warranted (`FLAG_SECURE`, privacy overlay when the scene resigns active). Secret fields disable autocorrect and suggestions; copied secrets are marked sensitive (`ClipDescription.EXTRA_IS_SENSITIVE`) or local-only with expiry (`UIPasteboard`). Exception: user-initiated export of the user's own data.

### MOB-03 · MUST · Cryptography uses platform APIs with hardware-backed, non-exportable keys
- scope: @mobile-app
- verify: guard:weak-crypto, guard:secrets, review
- refs: OWASP MASVS v2 MASVS-CRYPTO-1; OWASP MASVS v2 MASVS-CRYPTO-2
- tier: commercial
- when: archetype:mobile-app
- tags: crypto, keys

Use CryptoKit, Android Keystore with Tink, or audited libraries (libsodium); never custom algorithms, ECB mode, static IVs, MD5/SHA-1 for security purposes, or non-cryptographic RNGs for secrets. Generate keys on device in the Secure Enclave, StrongBox or TEE when available — non-exportable, purpose-bound and, for sensitive keys, gated by user authentication. Never hardcode keys or derive them from device identifiers. Exception: interoperability with a legacy protocol, documented in an ADR with a migration plan.

## Authentication and network

### MOB-04 · MUST · Sign-in uses OAuth 2.0 for native apps; biometrics unlock keys, not booleans
- scope: @mobile-app
- verify: skill:security-review, review
- refs: RFC 8252; RFC 7636; OWASP MASVS v2 MASVS-AUTH-1; OWASP MASVS v2 MASVS-AUTH-2; OWASP MASVS v2 MASVS-AUTH-3
- tier: commercial
- when: archetype:mobile-app
- tags: auth, oauth, biometrics

Authenticate through the system browser (`ASWebAuthenticationSession`, Android Custom Tabs) with Authorization Code + PKCE; never an embedded WebView for third-party login and never a client secret in the app. Refresh tokens are rotated and stored per MOB-01; logout revokes them server-side. Biometric prompts unlock a Keychain/Keystore key (`BiometricPrompt` with `CryptoObject`, `LAContext` with access control) rather than flipping a local flag. Sensitive operations (payouts, credential changes) require step-up authentication verified by the server. Exception: none.

### MOB-05 · MUST · All traffic uses TLS with platform certificate validation intact
- scope: @mobile-app
- verify: guard:tls-verify-off, ci:mobile-sast, review
- refs: OWASP MASVS v2 MASVS-NETWORK-1; CWE-295
- tier: mvp
- when: archetype:mobile-app
- tags: network, tls

No cleartext HTTP: keep App Transport Security on (no `NSAllowsArbitraryLoads`) and set `cleartextTrafficPermitted="false"` in Android Network Security Config, with debug-only CAs under `debug-overrides`. Never override certificate or hostname validation: no trust-all `TrustManager`, no `HostnameVerifier` returning true, no `onReceivedSslError` calling `proceed()`, no `badCertificateCallback` returning true. Exception: localhost/emulator endpoints in debug builds only.

### MOB-06 · SHOULD · Certificate pinning is used only with a rotation and recovery plan
- scope: @mobile-app
- verify: skill:security-review, review
- refs: OWASP MASVS v2 MASVS-NETWORK-2; OWASP Pinning Cheat Sheet
- tier: critical
- when: archetype:mobile-app
- tags: network, pinning

Pin when the threat model includes hostile networks or high-value transactions (banking, health, admin apps). Pin public-key (SPKI) hashes rather than leaf certificates, include at least one backup key from a different key pair or CA, set an expiry (Android `pin-set expiration`), and keep a remote kill switch or forced-update path. Document owner and rotation calendar; test the pin-failure path. Never pin third-party endpoints you do not control. Exception: apps without high-value traffic may rely on standard TLS validation.

## Platform interaction and code

### MOB-07 · MUST · Deep links, intents and IPC inputs are validated as untrusted
- scope: @mobile-app
- verify: ci:mobile-sast, skill:security-review, review
- refs: OWASP MASVS v2 MASVS-PLATFORM-1; OWASP MASVS v2 MASVS-CODE-4
- tier: commercial
- when: archetype:mobile-app
- tags: deep-links, ipc, input-validation

Prefer verified links (Android App Links with `assetlinks.json` and `autoVerify`, iOS Universal Links with `apple-app-site-association`) over custom URL schemes for anything sensitive. Route every link through one parser with an allowlist of paths and typed, validated parameters. A link never performs a state-changing action, signs a user in, or opens an arbitrary URL in a WebView without confirmation. Export only Android components that must be exported (`android:exported`), protect them with permissions, and validate every incoming `Intent`, URL and extension payload. Exception: none.

### MOB-08 · MUST · WebViews are locked down
- scope: @mobile-app
- verify: ci:mobile-sast, review
- refs: OWASP MASVS v2 MASVS-PLATFORM-2
- tier: commercial
- when: archetype:mobile-app
- tags: webview, platform

WebViews load only allowlisted HTTPS origins; everything else opens in the system browser. JavaScript is disabled unless required; file and content access are off (`setAllowFileAccess(false)`, `setAllowContentAccess(false)`, no file-URL cross-access). Native bridges (`addJavascriptInterface`, `WKScriptMessageHandler`, React Native WebView `onMessage`) are never exposed to content you do not control, and every bridge message is validated with its origin. Exception: none.

### MOB-09 · MUST · A supported OS floor and a forced-update path are defined
- scope: @mobile-app
- verify: guard:deps-pinning, review
- refs: OWASP MASVS v2 MASVS-CODE-1; OWASP MASVS v2 MASVS-CODE-2; OWASP MASVS v2 MASVS-CODE-3
- tier: critical
- when: archetype:mobile-app
- tags: platform, updates, dependencies

Set a minimum OS version that still receives security patches (`minSdk`, deployment target) and review it yearly. Ship a server-driven minimum-version check (or Play In-App Updates) so vulnerable versions can be blocked. Third-party SDKs are inventoried, pinned and scanned for known vulnerabilities like any other dependency. Exception: enterprise fleets where MDM enforces versions.

### MOB-10 · SHOULD · Resilience controls protect high-value apps but never replace server-side checks
- scope: @mobile-app
- verify: skill:security-review, ci:mobile-sast, review
- refs: OWASP MASVS v2 MASVS-RESILIENCE-1; OWASP MASVS v2 MASVS-RESILIENCE-2; OWASP MASVS v2 MASVS-RESILIENCE-3; OWASP MASVS v2 MASVS-RESILIENCE-4
- tier: critical
- when: archetype:mobile-app
- tags: resilience, attestation

For apps handling money, health or regulated data: verify app and device integrity server-side (Play Integrity API, App Attest/DeviceCheck), enable code shrinking and obfuscation (R8 with tested keep rules), and detect tampering or debugging where the threat model justifies it. Treat these as risk signals that add friction; authorization and fraud decisions stay on the server. Exception: apps without high-value assets may stop at release-build hardening.

## Data, privacy and release

### MOB-11 · MUST · Offline-first sync has an explicit, tested conflict policy
- scope: @mobile-app
- verify: test:**/*sync*, test:**/*Sync*, review
- tier: commercial
- when: archetype:mobile-app
- tags: offline, sync, conflicts

Local writes go to a durable outbox with client-generated IDs and idempotency keys, so replay after crashes or duplicates is safe. Each synced entity declares its conflict policy — server-wins, last-writer-wins on server or hybrid logical clocks, field-level merge, CRDT, or user-resolved — documented in `docs/ARCHITECTURE.md`. The device clock is never the authority. The UI shows sync status and unresolved conflicts. Tests cover offline edit + concurrent server edit + reconnect. Exception: read-only offline caches.

### MOB-12 · MUST · Privacy declarations match actual data collection
- scope: @mobile-app
- verify: ci:privacy-manifest, skill:privacy-review, review
- refs: OWASP MASVS v2 MASVS-PRIVACY-1; OWASP MASVS v2 MASVS-PRIVACY-3; Apple — Privacy manifest files; Google Play — Data safety section
- tier: commercial
- when: archetype:mobile-app
- tags: privacy, store-compliance, permissions

Keep `PrivacyInfo.xcprivacy` (collected data types, tracking domains, required-reason APIs) for the app and each SDK, the App Store privacy details and the Google Play Data safety form accurate, updated in the same PR that adds an SDK, permission or data flow. Request runtime permissions in context, only when the feature needs them, with a working fallback when denied; prefer scoped alternatives (photo picker, approximate location). Ask App Tracking Transparency consent before any cross-app tracking. Exception: none.

### MOB-13 · MUST · Signing keys and store credentials never enter the repository
- scope: @mobile-app, @ci
- verify: guard:secrets, hook:pre-tool, review
- refs: CWE-321; CWE-798
- tier: mvp
- when: archetype:mobile-app
- tags: signing, secrets, release

Keystores (`*.jks`, `*.keystore`), `*.p12` certificates, `*.p8` App Store Connect keys, Play service-account JSON and their passwords live in the CI secret store or managed signing (Play App Signing, Xcode Cloud, fastlane match with encrypted, access-controlled storage). CI decrypts them at build time; the agent never reads or prints them (deny them in `harness/policy/paths.json`). If an upload key leaks, rotate it through the store's reset process immediately. Exception: locally generated, git-ignored debug keystores.

### MOB-14 · MUST · Releases are gated by crash, ANR and startup budgets with staged rollout
- scope: @mobile-app, @ci
- verify: ci:release-gate, review
- refs: Android vitals (Google Play Console); Apple MetricKit
- tier: commercial
- when: archetype:mobile-app
- tags: release, stability, performance

Track crash-free users, ANR rate, cold-start time and app size per release (Crashlytics, Sentry, Play vitals, MetricKit). Stay below Play's bad-behavior thresholds (user-perceived crash rate 1.09%, ANR rate 0.47%) and set stricter project targets (e.g., ≥ 99.5% crash-free users, cold start p90 < 2 s on a low-end reference device). Roll out in stages (1% → 10% → 50% → 100%) and halt on any budget breach. Upload symbol files (dSYM, R8 mapping) for every release. Exception: none.
