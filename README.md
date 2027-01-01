# DollarPort Edu website

## Run locally

1. Install Node.js 18 or newer.
2. Run `npm start` from this folder.
3. Open `http://127.0.0.1:8766/` and the admin panel at `/admin`.
4. On the first admin visit, create a private password (at least 12 characters).

The Node server powers the admission form, admin panel, announcement popup, and editable footer contact details. GitHub Pages is static hosting and cannot run these server routes. Deploy the complete site on a Node.js host that provides persistent storage for the `runtime-data` folder.

## Data handling

`runtime-data/` is created automatically and intentionally excluded from Git. Do not commit admission records, admin credentials, or runtime files.
