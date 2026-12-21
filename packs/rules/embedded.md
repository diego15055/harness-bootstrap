# Embedded and firmware

Rules for firmware and embedded software — bare-metal, RTOS and embedded Linux: memory safety, coding standards, watchdogs, timing, secure boot and updates, device credentials and hardware-in-the-loop testing. Activated for `embedded` components.

## Memory and language safety

### EMB-01 · MUST · Buffers and indices are bounds-checked; unbounded string APIs are banned
- scope: @embedded
- verify: guard:dangerous-code, lint:clang-tidy, lint:cppcheck
- refs: SEI CERT C STR31-C; SEI CERT C ARR30-C; SEI CERT C MSC24-C; CWE-120; CWE-787
- tier: mvp
- when: archetype:embedded
- tags: embedded, memory-safety

Never use `gets`, `strcpy`, `strcat`, `sprintf`, `vsprintf` or `scanf("%s")`; use length-bounded APIs (`snprintf`, `memcpy` with checked sizes) and validate every length, index and count arriving from radio, bus, file or network before use. Pass buffers together with their sizes. Compile with `-Wall -Wextra -Werror`, plus `-fstack-protector-strong` and `_FORTIFY_SOURCE` where the toolchain supports them. In Rust or Ada, every `unsafe` block or unchecked access carries a safety comment. Exception: none.

### EMB-02 · MUST · No dynamic memory allocation after initialization
- scope: @embedded
- verify: lint:cppcheck, lint:clang-tidy, review
- refs: MISRA C:2012 Dir 4.12; MISRA C:2012 Rule 21.3
- tier: commercial
- when: archetype:embedded
- tags: embedded, memory, determinism

Allocate statically or during initialization (static pools, fixed-size block allocators, RTOS static creation APIs such as FreeRTOS `xTaskCreateStatic`). Once the scheduler or main loop starts, `malloc`, `free` and `new` are forbidden on runtime paths. Size stacks and pools from measured high-water marks with margin, and check them at runtime. Exception: embedded Linux user-space components without real-time or safety requirements, documented in an ADR.

### EMB-03 · MUST · A recognized coding standard is enforced by static analysis, with recorded deviations
- scope: @embedded
- verify: lint:cppcheck, lint:clang-tidy, ci:static-analysis
- refs: MISRA C:2012; MISRA Compliance:2020; SEI CERT C Coding Standard
- tier: commercial
- when: archetype:embedded
- tags: embedded, coding-standard, static-analysis

Choose the standard in an ADR — MISRA C:2012 for safety-related code, SEI CERT C for security-focused code, AUTOSAR C++14 or MISRA C++:2023 for C++ — and enforce it in CI with an analyzer (cppcheck MISRA addon, clang-tidy `cert-*` and `bugprone-*`, PC-lint Plus, Polyspace, CodeSonar). New violations fail the build. Each deviation is recorded with rationale and approval, never silently suppressed. Exception: vendor HAL/SDK code, isolated in a vendor directory and excluded explicitly.

### EMB-04 · MUST · Integer arithmetic and shared state are free of undefined behavior
- scope: @embedded
- verify: lint:clang-tidy, lint:cppcheck, review
- refs: SEI CERT C INT32-C; MISRA C:2012
- tier: commercial
- when: archetype:embedded
- tags: embedded, undefined-behavior, concurrency

Use fixed-width types (`uint32_t`), check or saturate arithmetic that can overflow (signed overflow is undefined behavior), and avoid implicit narrowing conversions. Data shared between ISRs and tasks, or between cores, uses atomics, critical sections or RTOS primitives — `volatile` alone is not synchronization. Run sanitizers (UBSan, ASan) on host builds of the hardware-independent logic. Exception: none.

## Runtime robustness

### EMB-05 · MUST · A hardware watchdog supervises the system
- scope: @embedded
- verify: ci:hil, test:**/test_*, review
- refs: IEC 61508
- tier: commercial
- when: archetype:embedded
- tags: embedded, watchdog, safety

Enable the independent hardware watchdog in production builds from early boot. Feed it only from a supervisor that confirms every critical task checked in within its deadline — never from an ISR, a timer callback or an unconditional loop. On a watchdog reset, record the reset reason and enter a defined safe state. A HIL test proves that a hung task causes a reset. Exception: debug sessions where the debugger pauses the watchdog in hardware.

### EMB-06 · MUST · Real-time paths have measured timing budgets
- scope: @embedded
- verify: ci:hil, review
- tier: commercial
- when: archetype:embedded
- tags: embedded, real-time, timing

Every ISR and periodic task has a documented deadline and a worst-case execution time budget measured on target hardware (cycle counters, SEGGER SystemView, Tracealyzer, GPIO toggles with a logic analyzer). ISRs stay short: no blocking calls, logging or allocation — defer work to tasks. Prevent priority inversion with priority-inheritance mutexes. HIL runs in CI fail when a budget is exceeded. Exception: components without real-time requirements, documented as such.

### EMB-07 · SHOULD · Faults leave forensic evidence
- scope: @embedded
- verify: ci:hil, review
- tier: critical
- when: archetype:embedded
- tags: embedded, diagnostics

Fault handlers (HardFault, panic, failed assert) capture registers, a stack trace and the reset reason into a no-init RAM region or a flash log, then reset into a safe state; the next boot reports the record through telemetry or the service port. Keep symbol files for every release so field crash dumps can be decoded (e.g., Zephyr coredump, Memfault). Exception: none.

## Boot, updates and credentials

### EMB-08 · MUST · Firmware updates are signed, verified and rollback-safe
- scope: @embedded
- verify: ci:hil, test:**/test_*, review
- refs: NIST SP 800-193; RFC 9019; RFC 9124; ETSI EN 303 645
- tier: commercial
- when: archetype:embedded
- tags: embedded, ota, secure-update

The bootloader verifies a signature over every image (MCUboot, U-Boot verified boot, SUIT manifests) before booting it. A/B slots or swap-with-revert ensure that a failed or interrupted update — including power loss — boots the previous image; the new image is confirmed only after a self-test. A monotonic security version counter enforces anti-rollback. Signing keys live in an HSM or KMS used by CI, never on developer machines. Exception: none for field-deployed devices.

### EMB-09 · MUST · Production devices use secure boot and locked debug ports
- scope: @embedded
- verify: ci:hil, review
- refs: NIST SP 800-193; IEC 62443-4-2
- tier: critical
- when: archetype:embedded
- tags: embedded, secure-boot, hardening

Production devices establish a chain of trust from immutable ROM and a root key hash in eFuse/OTP, through the bootloader, to the application, and refuse unsigned code. JTAG/SWD and serial consoles are disabled or authenticated, flash readout protection is enabled, and manufacturing provisioning is a scripted, audited step. Exception: engineering samples, physically marked and excluded from shipment.

### EMB-10 · MUST · Firmware images contain no secrets or shared credentials
- scope: @embedded
- verify: guard:secrets, review
- refs: ETSI EN 303 645; CWE-798; CWE-321
- tier: mvp
- when: archetype:embedded
- tags: embedded, secrets, provisioning

No private keys, API tokens, Wi-Fi passwords or universal default passwords in source, build configuration or images — anything in flash can be dumped. Provision unique per-device identities and credentials at manufacturing into a secure element, TPM, TrustZone/TEE or protected storage; first-boot flows force unique credentials. Exception: public keys and root certificates used for verification.

## Testing

### EMB-11 · MUST · CI runs host unit tests and hardware-in-the-loop or simulator tests
- scope: @embedded, @ci
- verify: ci:hil, test:**/test_*
- tier: commercial
- when: archetype:embedded
- tags: embedded, testing, hil

Keep business logic hardware-independent behind a HAL and unit-test it on the host (Unity, CppUTest, GoogleTest, `cargo test`) on every PR. Integration tests run on target rigs or simulators (Renode, QEMU, Zephyr `native_sim`) in CI for every merge to the main branch, covering boot, update, watchdog and peripheral flows. Flaky rigs are fixed, not skipped. Exception: none.
