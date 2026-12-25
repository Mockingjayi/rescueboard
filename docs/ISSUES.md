# Beginner Friendly Issues

Each issue is scoped for a first contribution. Comment before starting so work is not duplicated.

1. **Improve README screenshots:** add desktop and mobile screenshots with synthetic data only. Acceptance: images load in README and show radar, Shelf Radar, and Todays 5.
2. **Add sample data for another country:** create a synthetic CSV with local currency wording in notes and different shelf names. Acceptance: import works and no real business data is included.
3. **Test month year expiry:** add logic tests for February leap year and December month year input. Acceptance: `node tests/logic.test.js` passes.
4. **Accessibility pass:** check keyboard focus, labels, colour contrast, and dialog close flow. Acceptance: list fixes made and test with keyboard only.
5. **Alert wording review:** improve Todays 5 next action text for clarity. Acceptance: wording stays plain, no medical advice, no compliance claim.
6. **Supplier draft templates:** add a second polite template for exchange instead of return. Acceptance: human approval still required and template invents no supplier policy.
7. **CSV import errors:** show row level errors for bad quantity or missing product. Acceptance: bad rows are reported without wiping current data.
8. **Shelf name editor:** let users rename shelves in demo data through the interface. Acceptance: filters and Shelf Radar update after rename.
9. **Print weekly digest:** add a print friendly owner digest view. Acceptance: print preview shows buckets, Todays 5, overdue actions, and money states.
10. **Language pack starter:** extract visible strings or add a Hausa, Yoruba, or Igbo glossary for key labels. Acceptance: no machine translated medical claims and a native speaker review note is included.
11. **Airtable schema doc:** document tables and fields for a phase 2 Airtable adapter. Acceptance: schema matches batch fields and includes API limit warnings.
12. **Telegram digest mock:** design message text for weekly digest and urgent alert. Acceptance: message fits one screen and names owner and due date.
13. **Empty state polish:** improve screens when filters return no batches or Todays 5 is empty. Acceptance: user knows how to reset demo or clear filters.
14. **Icon and theme variants:** propose an alternate icon that still reads at small size. Acceptance: 192 and 512 PNG exports are included.
