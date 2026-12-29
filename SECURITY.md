# Security

Gator Campus Sim is a static website with no server, logins or database. Everything it runs is in this repository.

If you find a security problem, please don't open a public issue. Use **Report a vulnerability** on the repository's Security tab.

Automatic checks block code that loads scripts from other websites or uses `eval`. Workflows for pull requests from forks run with read-only access and no secrets.
