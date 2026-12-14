I built PK Calculator, a free open-source pharmacokinetic workbench that runs completely in your browser.

Most single-profile PK work sits between expensive commercial suites (WinNonlin, Monolix), code-heavy R/Julia scripts, fragile Excel macros, or one-formula bedside calculators that hide how the numbers were derived.

PK Calculator puts the full single-dose workflow in one deterministic client-side tab:

1. Input & Dose: Paste plasma concentrations, upload CSV, or try 5 built-in textbook presets with regulatory BLQ handling.
2. Plot & Model ID: Inspect linear and semi-log plots with automatic route inference, Feathering seeding, weighted Levenberg–Marquardt refinement (1/C² default), RK4 ODE fitting for Michaelis–Menten elimination, and AICc model ranking.
3. Parameters & Proof: Review Linear-Up / Log-Down NCA metrics, compartmental parameter uncertainty (SE, %CV, 95% CI), and expandable KaTeX derivations showing every symbolic formula with your substituted numbers.
4. Clinical Dosing: Carry fitted parameters straight into intermittent or continuous IV linear regimens, or saturable Michaelis–Menten dosing with salt factor S, bioavailability F, and Ludden two-point estimation.

Everything runs locally in TypeScript with zero backend, so patient and study concentrations stay on your device. The numerical engine is verified against 6 published clinical datasets (Indomethacin, Theophylline, Phenytoin, and ACOP 2016 benchmarks).

Live app: https://pk-calculator.by-dhruvik.in

Source code (Apache-2.0): https://github.com/heyiamnotacoder/pk-calculator

Feedback from pharmacology students, clinical pharmacists, and pharmacometricians is very welcome.

(Educational and clinical decision-support tool. Always verify dosing with clinical judgment, TDM, and institutional protocols.)

#Pharmacokinetics #ClinicalPharmacology #Pharmacometrics #Pharmacology #OpenSource #PharmacyEducation
