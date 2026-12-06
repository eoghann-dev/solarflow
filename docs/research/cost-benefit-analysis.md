# Cost and Benefit Analysis for SolarFlow: Revised Scenario Analysis

**Project:** SolarFlow — Web-Based Operations Management System for a Solar Energy Business

**Prepared as:** Academic sample cost and benefit analysis

**Currency:** Philippine Peso (PHP, ₱)

> **Important notice.** All financial figures in this document are hypothetical estimates prepared for academic documentation. They are not actual expenditures, approved budgets, market quotations, or verified costs. No amount in this document has been paid, committed, or confirmed by a supplier or service provider. The rates, hours, and quantities are illustrative assumptions intended to demonstrate the structure of a cost and benefit analysis. They should not be used as a procurement basis without independent validation.

## 1. Introduction and Objective

The original version of this analysis estimated a development cost of **₱637,296** and a first-year operating cost of **₱301,888**, producing a template-derived return on investment (ROI) of **52.63%**. The revised requirement is an ROI of at least **75%** using the professor's prescribed formula:

```text
ROI = [(DC - OC) / DC] × 100
```

Where:

- **DC** = Development Cost
- **OC** = Operating Cost

For the result to be at least 75%, the operating cost must satisfy:

```text
OC ≤ 0.25 × DC
```

In other words, the first-year operating cost must be no more than 25% of the development cost. This document reviews the existing hypothetical expenses, presents three alternative scenarios, recommends the most academically defensible scenario that meets the target, and recalculates the ROI, savings, and payback figures using the prescribed formulas. All figures remain hypothetical.

## 2. Review of the Existing Cost Structure

### 2.1 Development Cost Review

The existing development cost is **₱637,296**, composed of **₱591,000** for personnel, **₱29,296** for materials and machines, and **₱17,000** for miscellaneous expenses. The development roles and rates are generally reasonable for a small Philippine-based project. The Programmer is engaged for four months, while the other roles are engaged for three months each. No development role is removed in this revision because each role supports a necessary part of the project: implementation, requirements analysis, data design, quality assurance, and interface design.

**Table 1.** *Assessment of Existing Development Expenses*

| Expense Item | Existing Estimate (₱) | Assessment | Treatment in the Revised Analysis |
|---|---:|---|---|
| Programmer | 180,000 | Necessary; four months at ₱45,000 per month is reasonable for the implementation workload | Retained in all scenarios |
| System Analyst | 120,000 | Necessary for requirements, process design, and documentation | Retained in all scenarios |
| Data Analyst | 105,000 | Necessary for schema design, data validation, and reporting requirements | Retained in all scenarios |
| QA Tester | 90,000 | Necessary for functional and regression testing | Retained in all scenarios |
| Web Designer | 96,000 | Useful for interface quality; removing the role would shift design work to the Programmer and risk lower quality | Retained in all scenarios |
| Material and machine expenses | 29,296 | Necessary and modest; supports development, backup, and documentation | Retained in all scenarios |
| Miscellaneous expenses | 17,000 | Necessary; the contingency reserve should not be removed | Retained in all scenarios |
| **Total** | **637,296** | — | — |

Development cost is deliberately held constant across all three scenarios. Reducing development cost would not help meet the 75% target under the prescribed formula. Because `ROI = 1 - (OC / DC)`, a lower development cost with the same operating cost would increase the `OC / DC` ratio and therefore lower the ROI. Cutting development roles or rates would also weaken the project scope and quality without improving the professor's ROI measure. The appropriate focus of optimization is therefore the operating cost.

### 2.2 Operating Cost Review

The existing operating cost is **₱301,888** for the first twelve months after deployment. It is composed of **₱180,000** for personnel, **₱75,888** for materials and machines, and **₱46,000** for miscellaneous expenses. The largest recurring item is the part-time System Administrator, followed by hosting, database hosting, internet access, and maintenance support.

**Table 2.** *Assessment of Existing Operating Expenses*

| Expense Item | Existing Estimate (₱) | Assessment | Optimization Potential |
|---|---:|---|---|
| System Administrator / maintenance personnel | 180,000 | Highest recurring cost; necessary, but the assumed 20 hours per month may exceed the needs of an admin-only, low-volume MVP | Reduce hours while keeping the same hourly rate |
| Cloud application hosting | 18,000 | Necessary; the standard plan may be above the requirements of a small deployment | Use a lower-tier plan |
| Managed PostgreSQL hosting | 14,400 | Necessary; the current plan may be above MVP requirements | Use a lower-tier managed plan |
| Internet subscription | 20,388 | Necessary, but charging the full subscription overstates the incremental cost because the business already has internet | Allocate only the incremental share |
| Electricity | 12,000 | Necessary, but charging a full share overstates the incremental cost | Allocate only the incremental share |
| Backup storage | 6,000 | Necessary; the amount is modest but can be optimized | Use lower-cost cloud storage |
| Maintenance and technical support | 24,000 | Necessary for specialized fixes; the allocation may be higher than required | Limit to occasional support |
| Communication | 6,000 | Necessary but modest | Reduce the allowance |
| Transportation | 6,000 | Necessary for occasional on-site support | Reduce the allowance |
| Contingency | 10,000 | Necessary; should not be removed | Keep a smaller but adequate reserve |
| Domain name registration | 1,500 | Necessary; low cost | Keep unchanged |
| Monitoring and email service | 3,600 | Useful for uptime monitoring and notifications | Use low-cost or free tiers |
| **Total** | **301,888** | — | — |

The review identifies three categories of operating expenses. First, expenses that should remain because they are necessary include the System Administrator, cloud hosting, database hosting, backup storage, domain registration, maintenance support, and contingency. Second, expenses that can reasonably be optimized include administrator hours, hosting and database tiers, internet and electricity allocation, backup storage, monitoring, communication, and transportation. Third, expenses that require additional justification are the reduced administrator hours and the incremental allocation of internet and electricity. These assumptions are explained in Section 3 and are not presented as verified savings.

No necessary service is removed in any scenario. The optimization is achieved by matching staffing hours to the actual workload, selecting appropriate service tiers, and charging only the incremental cost of utilities that the business already pays for.

## 3. Scenario Design and Common Assumptions

### 3.1 Common Development Assumptions

All three scenarios use the same development scope, team composition, monthly rates, and four-month schedule. The development cost is therefore **₱637,296** in every scenario. The detailed development tables appear in Section A. Holding development cost constant isolates the effect of operating-model choices and prevents the comparison from being distorted by changes in project scope.

### 3.2 Operating Model Assumptions

The scenarios differ mainly in staffing hours, infrastructure tier, utility allocation, and support allowances.

- **Staffing hours.** The administrator's effective rate is held at **₱750 per hour** in all scenarios. Scenario A assumes 20 hours per month (₱15,000 per month), Scenario B assumes 12 hours per month (₱9,000 per month), and Scenario C assumes 10 hours per month (₱7,500 per month). The hourly rate is not reduced; only the number of hours is adjusted to match the workload of an admin-only system used by a small business.
- **Specialized support.** Occasional developer or technical support is charged at **₱500 per hour**. Scenario A assumes four hours per month (₱2,000 per month), while Scenarios B and C assume two hours per month (₱1,000 per month). This support is distinct from routine administration.
- **Infrastructure tiers.** Scenario A uses standard cloud hosting and database plans. Scenario B uses mid-tier plans. Scenario C uses entry-level plans that are appropriate for a low-traffic, single-tenant application.
- **Internet and electricity.** Scenario A conservatively charges the full monthly internet subscription and a full electricity share. Scenarios B and C charge only the incremental shares attributable to SolarFlow, because the business already pays for internet and electricity for its normal operations. This is an allocation assumption, not a removal of the expense.
- **Necessary services retained.** All scenarios retain backup storage, domain registration, monitoring, maintenance support, communication, transportation, and a contingency reserve.

**Table 3.** *Operating Model Assumptions by Scenario*

| Assumption | Scenario A: Conservative | Scenario B: Optimized | Scenario C: Cost-Efficient |
|---|---|---|---|
| System administrator hours per month | 20 | 12 | 10 |
| Administrator effective rate (₱/hour) | 750 | 750 | 750 |
| Specialized support hours per month | 4 | 2 | 2 |
| Specialized support effective rate (₱/hour) | 500 | 500 | 500 |
| Cloud hosting tier | Standard | Mid-tier | Entry-level |
| Database hosting tier | Standard | Mid-tier | Entry-level |
| Internet allocation | Full subscription | Incremental share | Incremental share |
| Electricity allocation | Full share | Incremental share | Incremental share |
| Backup plan | Standard | Reduced | Entry-level |
| Contingency reserve (₱/year) | 10,000 | 7,500 | 5,000 |

### 3.3 Scenario Cost Comparison

Table 4 compares the estimated first-year operating costs of the three scenarios by line item. The table preserves the original figures in Scenario A for transparency. Scenario B applies moderate optimization. Scenario C applies the leanest operating model that still retains all necessary services.

**Table 4.** *Comparison of Estimated First-Year Operating Costs by Scenario (Hypothetical)*

| Operating Expense Item | A: Conservative (₱) | B: Optimized (₱) | C: Cost-Efficient (₱) |
|---|---:|---:|---:|
| System Administrator / maintenance personnel | 180,000 | 108,000 | 90,000 |
| Cloud application hosting | 18,000 | 12,000 | 9,600 |
| Managed PostgreSQL hosting | 14,400 | 8,400 | 4,800 |
| Internet subscription (allocation varies by scenario) | 20,388 | 12,000 | 6,000 |
| Electricity (allocation varies by scenario) | 12,000 | 7,200 | 3,600 |
| Backup storage | 6,000 | 3,600 | 2,400 |
| Domain name registration | 1,500 | 1,500 | 1,500 |
| Monitoring and email service | 3,600 | 2,400 | 1,200 |
| Maintenance and technical support | 24,000 | 12,000 | 12,000 |
| Communication | 6,000 | 3,600 | 2,400 |
| Transportation | 6,000 | 3,600 | 2,400 |
| Contingency | 10,000 | 7,500 | 5,000 |
| **Total Operating Cost** | **301,888** | **181,800** | **140,900** |

Table 5 summarizes the three scenarios using the prescribed formulas. The development cost is the same in all scenarios. The operating cost is the first-year operating cost. Savings are computed as `S = DC - OC`, ROI as `[(DC - OC) / DC] × 100`, and the payback ratio as `PP = DC / S`.

**Table 5.** *Scenario Summary Using the Prescribed Formulas (Hypothetical)*

| Financial Item | A: Conservative | B: Optimized | C: Cost-Efficient |
|---|---:|---:|---:|
| Development Cost (DC) | ₱637,296 | ₱637,296 | ₱637,296 |
| Operating Cost (OC), first 12 months | ₱301,888 | ₱181,800 | ₱140,900 |
| Savings (S = DC - OC) | ₱335,408 | ₱455,496 | ₱496,396 |
| ROI = [(DC - OC) / DC] × 100 | 52.63% | 71.47% | 77.89% |
| Operating cost as % of development cost | 47.37% | 28.53% | 22.11% |
| Meets the 75% target? | No | No | Yes |
| Template-derived payback ratio (not validated) | 1.90 years | 1.40 years | 1.28 years |

The scenario totals are calculated as follows:

```text
Scenario A:
OC = ₱180,000 + ₱75,888 + ₱46,000 = ₱301,888
S  = ₱637,296 - ₱301,888 = ₱335,408
ROI = (₱335,408 / ₱637,296) × 100 = 52.63%
PP = ₱637,296 / ₱335,408 = 1.90

Scenario B:
OC = ₱108,000 + ₱47,100 + ₱26,700 = ₱181,800
S  = ₱637,296 - ₱181,800 = ₱455,496
ROI = (₱455,496 / ₱637,296) × 100 = 71.47%
PP = ₱637,296 / ₱455,496 = 1.40

Scenario C:
OC = ₱90,000 + ₱29,100 + ₱21,800 = ₱140,900
S  = ₱637,296 - ₱140,900 = ₱496,396
ROI = (₱496,396 / ₱637,296) × 100 = 77.89%
PP = ₱637,296 / ₱496,396 = 1.28
```

The payback values are shown only because the template requires the calculation. They are not validated payback periods because the savings value is not a recurring annual saving. This limitation is explained in Section E.

## A. Development Cost

The development cost is common to all three scenarios. The detailed tables in this section therefore apply to Scenario A, Scenario B, and the recommended Scenario C. The recommended Scenario C is used as the primary analysis in Sections B through E.

### A.1 People Hired

The development team consists of five roles, with one person hired for each role. The staffing model reflects a small project in which team members work concurrently. The Programmer is engaged for four months to cover implementation and integration. The System Analyst, Data Analyst, QA Tester, and Web Designer are engaged for three months each. The System Analyst handles requirements, process design, and documentation. The Data Analyst supports database design, data validation, and reporting requirements. The QA Tester prepares test cases and performs functional and regression testing. The Web Designer produces the interface design and supports front-end implementation.

The total price for each role is computed as:

```text
Total Price = Number Hired × Monthly Payment × Number of Months
```

For example, the Programmer's estimated cost is:

```text
1 × ₱45,000 × 4 months = ₱180,000
```

**Table 6.** *Estimated Development Personnel Costs, Common to All Scenarios (Hypothetical)*

| People Hired | No. Hired | Payment (₱/month) | Time Period (months) | Total Price (₱) |
|---|---:|---:|---:|---:|
| Programmer | 1 | 45,000 | 4 | 180,000 |
| System Analyst | 1 | 40,000 | 3 | 120,000 |
| Data Analyst | 1 | 35,000 | 3 | 105,000 |
| QA Tester | 1 | 30,000 | 3 | 90,000 |
| Web Designer | 1 | 32,000 | 3 | 96,000 |
| **Grand Total** | **5** | — | — | **591,000** |

The personnel subtotal is:

```text
₱180,000 + ₱120,000 + ₱105,000 + ₱90,000 + ₱96,000 = ₱591,000
```

### A.2 Material and Machine Expenses

Material and machine expenses include the resources needed to support development work. Internet and electricity are treated as monthly development-period costs for four months. The external solid-state drive is a one-time backup and transfer device. Cloud backup is a small monthly subscription used during development. Printing and documentation materials and general office supplies are treated as one-time lots. No server hardware is included because the proposed deployment is cloud-based.

**Table 7.** *Estimated Development Material and Machine Expenses, Common to All Scenarios (Hypothetical)*

| Items Description | No. of Units | Unit Price (₱) | Total Price (₱) |
|---|---:|---:|---:|
| Internet subscription (monthly, development period) | 4 | 1,699 | 6,796 |
| Electricity (monthly, development period) | 4 | 2,500 | 10,000 |
| External solid-state drive for backup and file transfer | 1 | 4,500 | 4,500 |
| Cloud backup subscription (monthly, development period) | 4 | 500 | 2,000 |
| Printing and documentation materials (lot) | 1 | 3,500 | 3,500 |
| General office supplies (lot) | 1 | 2,500 | 2,500 |
| **Grand Total** | — | — | **29,296** |

The material and machine subtotal is:

```text
₱6,796 + ₱10,000 + ₱4,500 + ₱2,000 + ₱3,500 + ₱2,500 = ₱29,296
```

### A.3 Miscellaneous Expenses

Miscellaneous expenses cover project-related services that are not classified as personnel or equipment. Transportation supports coordination meetings and occasional on-site validation. Communication covers mobile data or load used for project coordination. A small contingency reserve is included for incidental expenses. These amounts are hypothetical and are not based on actual receipts.

**Table 8.** *Estimated Development Miscellaneous Expenses, Common to All Scenarios (Hypothetical)*

| Service Rendered | Time Period | Rate (₱) | Total Price (₱) |
|---|---|---:|---:|
| Transportation for coordination and validation | 4 months | 2,000/month | 8,000 |
| Communication (mobile data or load) | 4 months | 1,000/month | 4,000 |
| Contingency for incidental project expenses | 1 lot | 5,000 | 5,000 |
| **Grand Total** | — | — | **17,000** |

The miscellaneous subtotal is:

```text
₱8,000 + ₱4,000 + ₱5,000 = ₱17,000
```

### A.4 Total Development Cost

The total development cost is the sum of the three development components:

```text
Development Cost = People Hired + Material and Machine Expenses + Miscellaneous Expenses
Development Cost = ₱591,000 + ₱29,296 + ₱17,000
Development Cost = ₱637,296
```

Therefore, the estimated total development cost of SolarFlow is **₱637,296** in all three scenarios. This is a hypothetical estimate for academic purposes and not an actual project budget.

## B. Operating Cost

This section presents the detailed operating cost of the recommended **Scenario C: Cost-Efficient**. The operating cost covers the **first twelve months after deployment**. The same one-year period is used in the ROI, savings, and payback calculations. Scenario A and Scenario B use the same operating categories but different hours, service tiers, and utility allocations, as shown in Tables 3 and 4.

### B.1 People Hired

Scenario C assumes one part-time System Administrator or maintenance personnel. The role covers routine monitoring, backup verification, minor configuration changes, security updates, user support, and coordination with the developer for technical issues. The business owner handles day-to-day operations, so the administrator is engaged for approximately **10 hours per month** at an effective rate of **₱750 per hour**. The resulting monthly payment is **₱7,500**, or **₱90,000** for twelve months. The hourly rate is the same as in the other scenarios; only the number of hours is lower.

**Table 9.** *Estimated Operating Personnel Costs for Recommended Scenario C (Hypothetical)*

| People Hired | No. Hired | Payment (₱/month) | Time Period (months) | Total Price (₱) |
|---|---:|---:|---:|---:|
| System Administrator / Maintenance Personnel (part-time, approximately 10 hours/month) | 1 | 7,500 | 12 | 90,000 |
| **Grand Total** | **1** | — | — | **90,000** |

The operating personnel subtotal is:

```text
10 hours/month × ₱750/hour = ₱7,500/month
₱7,500/month × 12 months = ₱90,000
```

### B.2 Material and Machine Expenses

Scenario C uses entry-level cloud services appropriate for a low-traffic, single-tenant application. The application hosting and managed PostgreSQL database are separate cloud services; the database is not self-hosted on the application instance, so the two charges are not duplicates. Internet and electricity are charged only at their incremental shares because the business already pays for these utilities. Backup storage, domain registration, and monitoring are retained because they are necessary for continuity and support.

**Table 10.** *Estimated Operating Material and Machine Expenses for Recommended Scenario C (Hypothetical)*

| Items Description | No. of Units | Unit Price (₱) | Total Price (₱) |
|---|---:|---:|---:|
| Cloud application hosting (entry-level, monthly) | 12 | 800 | 9,600 |
| Managed PostgreSQL database hosting (entry-level, monthly) | 12 | 400 | 4,800 |
| Internet subscription (incremental share, monthly) | 12 | 500 | 6,000 |
| Backup storage subscription (monthly) | 12 | 200 | 2,400 |
| Electricity (incremental share, monthly) | 12 | 300 | 3,600 |
| Domain name registration (annual) | 1 | 1,500 | 1,500 |
| Monitoring and email service (monthly) | 12 | 100 | 1,200 |
| **Grand Total** | — | — | **29,100** |

The operating material and machine subtotal is:

```text
₱9,600 + ₱4,800 + ₱6,000 + ₱2,400 + ₱3,600 + ₱1,500 + ₱1,200 = ₱29,100
```

### B.3 Miscellaneous Expenses

Scenario C retains maintenance and technical support, communication, transportation, and a contingency reserve. The maintenance and technical support line covers occasional specialized fixes and developer assistance that fall outside the routine monitoring and user support performed by the part-time administrator. It is therefore not a duplicate of the personnel cost in Table 9. The support is estimated at two hours per month at **₱500 per hour**, or **₱1,000 per month**. Communication and transportation are reduced but not removed. A **₱5,000** contingency reserve is retained for incidental operating expenses.

**Table 11.** *Estimated Operating Miscellaneous Expenses for Recommended Scenario C (Hypothetical)*

| Service Rendered | Time Period | Rate (₱) | Total Price (₱) |
|---|---|---:|---:|
| Maintenance and technical support | 12 months | 1,000/month | 12,000 |
| Communication (mobile data or load) | 12 months | 200/month | 2,400 |
| Transportation for occasional on-site support | 12 months | 200/month | 2,400 |
| Contingency for incidental operating expenses | 1 lot | 5,000 | 5,000 |
| **Grand Total** | — | — | **21,800** |

The operating miscellaneous subtotal is:

```text
₱12,000 + ₱2,400 + ₱2,400 + ₱5,000 = ₱21,800
```

### B.4 Total Operating Cost

The total operating cost for the first twelve months under Scenario C is:

```text
Operating Cost = People Hired + Material and Machine Expenses + Miscellaneous Expenses
Operating Cost = ₱90,000 + ₱29,100 + ₱21,800
Operating Cost = ₱140,900
```

Therefore, the estimated first-year operating cost for the recommended Scenario C is **₱140,900**. This is **22.11%** of the development cost:

```text
₱140,900 / ₱637,296 = 0.2211 = 22.11%
```

Because 22.11% is below the 25% threshold, Scenario C satisfies the professor's ROI requirement.

The following items are deliberately not counted twice:

- The four-month development-period internet and electricity costs in Table 7 are separate from the twelve-month operating-period incremental shares in Table 10.
- The external solid-state drive is a one-time development expense, while the backup storage subscription in Table 10 is an operating service.
- Cloud application hosting and managed PostgreSQL hosting are separate services, not two charges for the same server.
- The part-time administrator in Table 9 handles routine administration, while the maintenance and technical support in Table 11 covers occasional specialized assistance.
- Domain registration is treated only as an operating expense.
- Development personnel and operating personnel are different engagements and are not charged to both periods.

## C. Return on Investment (ROI)

The prescribed formula is:

```text
ROI = [(DC - OC) / DC] × 100
```

Where:

- **DC** = Development Cost
- **OC** = Operating Cost

### C.1 Recommended Scenario Calculation

Using the recommended Scenario C figures:

```text
DC = ₱637,296
OC = ₱140,900

ROI = [(₱637,296 - ₱140,900) / ₱637,296] × 100
ROI = (₱496,396 / ₱637,296) × 100
ROI = 0.7789 × 100
ROI = 77.89%
```

The recommended scenario therefore achieves a template-derived ROI of **77.89%**, which exceeds the required **75%**.

### C.2 Comparison Across Scenarios

Table 5 shows the ROI of all three scenarios. Scenario A, which preserves the original assumptions, produces **52.63%**. Scenario B, which applies moderate optimization, produces **71.47%** and still falls short of the target. Scenario C produces **77.89%** and is the only scenario that meets the requirement.

The difference is driven by operating cost. Scenario A spends **47.37%** of development cost on first-year operations. Scenario B reduces this to **28.53%**. Scenario C reduces it to **22.11%**, which is below the 25% ceiling implied by the 75% ROI target.

### C.3 Interpretation and Limitations

Under the prescribed formula, a positive ROI indicates that the first-year operating cost is lower than the development cost. A result of 77.89% means that the difference between development cost and first-year operating cost is 77.89% of the development cost. This is a cost-reduction indicator, not conventional profit-based ROI. The formula does not include revenues, business benefits, cash-flow timing, inflation, financing costs, or the time value of money.

The result also compares a one-time development cost with a single year of operating cost. It is therefore a template-specific measure and not a complete investment appraisal. Meeting the 75% target shows that the estimated operating cost is low relative to the development cost under the stated assumptions; it does not prove that SolarFlow will be profitable or that the business will realize the computed savings.

## D. Savings

The prescribed formula is:

```text
S = DC - OC
```

Where:

- **S** = Savings
- **DC** = Development Cost
- **OC** = Operating Cost

### D.1 Recommended Scenario Calculation

```text
S = ₱637,296 - ₱140,900
S = ₱496,396
```

The estimated savings for the recommended Scenario C is **₱496,396**.

### D.2 Comparison Across Scenarios

Table 5 shows the savings for all three scenarios:

- Scenario A: **₱335,408**
- Scenario B: **₱455,496**
- Scenario C: **₱496,396**

Scenario C produces the largest difference because it has the lowest first-year operating cost. However, this amount is a cost differential, not cumulative profit and not a verified reduction in the business's existing expenses. It should not be interpreted as money already saved, as a recurring annual benefit, or as the total financial value of SolarFlow. The figure depends entirely on the hypothetical rates and on the one-year operating period selected for the analysis.

## E. Payback Period

The prescribed formula is:

```text
PP = DC / S
```

Where:

- **PP** = Payback Period
- **DC** = Development Cost
- **S** = Savings

### E.1 Recommended Scenario Calculation

```text
PP = ₱637,296 / ₱496,396
PP = 1.28
```

Under the template's implicit assumption that the savings value is a recurring annual amount, the result would be read as approximately **1.28 years**.

### E.2 Comparison Across Scenarios

Table 5 shows the template-derived payback ratios for all three scenarios:

- Scenario A: **1.90 years**
- Scenario B: **1.40 years**
- Scenario C: **1.28 years**

These values are shown for template compliance only.

### E.3 Assumptions and Limitations

The simplified formula assumes that:

1. The development cost is incurred at the start of the analysis.
2. The savings value is received evenly in each period.
3. The savings value remains constant over the payback period.
4. There is no discounting, inflation, taxation, or financing cost.
5. No additional costs or benefits arise after deployment.

These assumptions are restrictive. In this analysis, the savings value is computed as `S = DC - OC`, which is a difference between two total cost figures covering different time horizons: a one-time development cost and a twelve-month operating cost. It is **not** an independently estimated recurring annual saving.

Consequently, the computed values of 1.90, 1.40, and 1.28 are template-derived ratios rather than validated payback periods. They should not be presented as the actual time required for SolarFlow to recover its development cost. A meaningful payback analysis would require a separate estimate of recurring annual net benefits or cost reductions, together with assumptions about how those benefits change over time. Because this academic exercise does not establish such a recurring benefit stream, the payback results are shown only because the template requires them and should be interpreted with caution.

## 4. Summary of Financial Analysis

Table 12 summarizes the recommended Scenario C. All amounts are hypothetical and expressed in Philippine pesos.

**Table 12.** *Summary of Estimated Financial Results for Recommended Scenario C (Hypothetical)*

| Financial Item | Estimated Amount |
|---|---:|
| Total Development Cost | ₱637,296 |
| Total Operating Cost (first 12 months) | ₱140,900 |
| Estimated Savings | ₱496,396 |
| ROI | 77.89% |
| Payback Period | 1.28 years (template-derived; not a validated payback period) |

The recommended scenario meets the 75% ROI requirement because its operating cost is **₱140,900**, which is **22.11%** of the **₱637,296** development cost. The maximum operating cost allowed by the 75% target is **₱159,324**:

```text
0.25 × ₱637,296 = ₱159,324
```

Scenario C is therefore **₱18,424** below the maximum allowable operating cost. This provides approximately **13.08%** headroom before the ROI falls below 75%:

```text
(₱159,324 - ₱140,900) / ₱140,900 = 13.08%
```

In other words, the operating cost could increase by approximately 13.0% and the scenario would still meet the target.

## 5. Recommendation and Justification

Scenario C is the recommended financial scenario. It is the only scenario that achieves the required 75% ROI while retaining all necessary personnel and infrastructure. Its key figures are:

- Development cost: **₱637,296**
- First-year operating cost: **₱140,900**
- Savings: **₱496,396**
- ROI: **77.89%**
- Template-derived payback ratio: **1.28 years** (not a validated payback period)

The recommendation is academically defensible for the following reasons:

1. **It does not manipulate development cost.** All scenarios use the same development scope, team, rates, and duration. No development role is removed, and no salary is arbitrarily reduced.
2. **It does not cut the administrator's hourly rate.** The effective rate remains **₱750 per hour** in all scenarios. Scenario C simply assumes 10 hours per month instead of 20, which is reasonable for an admin-only system used by a small solar business where the owner handles daily operations. This is consistent with the documented project context, in which the business owner is the primary user and administrator of the MVP.
3. **It retains necessary services.** Backup storage, domain registration, monitoring, maintenance support, communication, transportation, and a contingency reserve remain in the budget. None of these is removed merely to reach the target.
4. **It uses appropriate infrastructure.** Entry-level cloud hosting and managed PostgreSQL plans are sufficient for a low-traffic, single-tenant MVP. The plans can be upgraded if usage grows.
5. **It uses a defensible utility allocation.** The business already pays for internet and electricity. Charging only the incremental share attributable to SolarFlow avoids overstating operating cost without pretending that the system consumes no resources.
6. **It has a reasonable margin.** Scenario C is not balanced exactly at 75%. It has approximately 13.08% headroom before the operating cost reaches the maximum allowed by the target.
7. **It is more defensible than the alternatives.** Scenario A is the conservative baseline and fails at 52.63%. Scenario B is a realistic optimization but still fails at 71.47%. Scenario C is the leanest model that remains operationally plausible while meeting the requirement.

Scenario C should still be treated as a hypothetical plan. Actual hosting prices, support hours, and utility allocations should be validated with quotations and actual usage data before the figures are used for procurement or budgeting.

## 6. Limitations and Conclusion

This revised analysis estimates a development cost of **₱637,296** and a first-year operating cost of **₱140,900** for the recommended Scenario C. Applying the professor's formula produces savings of **₱496,396**, an ROI of **77.89%**, and a template-derived payback ratio of **1.28 years**. The scenario meets the 75% requirement because its operating cost is 22.11% of development cost, below the 25% threshold.

The results remain hypothetical. They depend on assumed monthly rates, a four-month development schedule, a twelve-month operating period, entry-level cloud pricing, and a part-time support model. Actual costs would vary with the final scope, supplier pricing, deployment platform, usage volume, and support arrangements.

The prescribed ROI formula compares a one-time development cost with a single year of operating cost. It does not include revenues, recurring benefits, discounting, or multi-year cash flows. The payback formula likewise requires a recurring savings amount that this analysis does not independently establish. The ROI and payback figures should therefore be read as template-based indicators, not as a complete investment appraisal. A more rigorous study would incorporate measured operational benefits, multi-year cash flows, sensitivity analysis, and actual supplier quotations.
