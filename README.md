# React + TypeScript + Vite

## ShikshaMitra demo data

From the repository root, run `npm run seed:dev` with local MongoDB running
and the auth and meetings Prisma clients generated. The command uses the
services' `.env` database URLs. Use `npm run seed:dev -- --dry-run` to check the
targets without writing. A rerun updates the same fixture IDs and prints a
fresh password and links. Set `SEED_PASSWORD` to keep a chosen demo password.
The seed command only accepts loopback MongoDB targets and refuses production
environments.

The fixtures include administrator, teacher, student, unverified, and
suspended accounts, three invitation states, sample devices, reset and
verification links, all four classroom formats, a password-protected
host-first room, a recurring schedule, a cancelled class, and attendance
history with quality statistics. With FFmpeg installed, seeding also
generates a short local MP4. Restart the media service to make that recording
appear in the completed revision workshop.

Open the local Vite app and select **Dev**, or press **Alt+Shift+D**. Enter the
seed password printed by the command to switch demo accounts through the
regular sign-in flow. Use the teacher account for **Attendance and recordings**
and a second browser profile to join the same room as a student. Inside a
seeded call, the menu can send chat, reactions, questions, and a moderator poll through
the regular room connection. The menu also shows call state and checks gateway,
auth, email, meetings, and media HTTP health. It is excluded from production
builds.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
