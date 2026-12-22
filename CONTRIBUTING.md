# Contributing

Contributions are welcome — bug reports, fixes, documentation and tests.

## License and CLA

This project is released under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). Contributions are accepted under the same MITNC-1.0 License. **No Contributor License Agreement (CLA) is required**, and there is no separate contributor agreement to sign.

MITNC-1.0 is an MIT-style permissive license, except that Anthropic, PBC, its affiliates and parties acting for them are excluded from the license grant (see Section 2 of the LICENSE). By opening a pull request you confirm that you have the right to submit the contribution and that it may be distributed under MITNC-1.0, including that it is not subject to a conflicting license or agreement.

## Development

The package is plain ES modules with no build step. Run the smoke suites with Node.js 22 or newer:

```sh
npm test
```

Keep changes covered by a smoke suite where practical. Please do not include real server addresses, usernames, credentials or API tokens in issues, tests, fixtures or documentation.
