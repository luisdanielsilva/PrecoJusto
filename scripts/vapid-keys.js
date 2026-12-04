#!/usr/bin/env node
// Prints a VAPID key pair for .env (run once on the server; never commit the private key).
const k = require('web-push').generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}`);
