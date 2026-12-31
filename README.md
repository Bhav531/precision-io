# precision.io

A 3D browser game. Tour a tiny island, take on ten quick challenges, and get a score out of 100. Play solo, pass one phone around, or go 1v1 online.

Play it: https://bhav531.github.io/precision-io/

Plain HTML, CSS and JavaScript with [three.js](https://threejs.org) (MIT licence, in `vendor/`). There is no build step: serve this folder with any web server.

1v1 matches pass small score messages through public MQTT relays (`RELAYS` in `js/net.js`). They are free shared test services with no uptime promise, so point that list at a relay of your own before relying on it.
