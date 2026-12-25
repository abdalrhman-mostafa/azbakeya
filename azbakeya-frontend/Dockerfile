# syntax=docker/dockerfile:1
#
# The Next app as an image, built the same way the API's image is (../azbakeya-backend/Dockerfile):
# one stage that installs and builds with the lockfile, one that runs the built site as a non-root
# user. A deployment then has one shape to learn, and both images are built by CI before a push to
# main is believed.
#
# API_ORIGIN is a build argument on purpose. next.config.ts turns it into the /api rewrite, and Next
# compiles the rewrites into the build, so the value has to be right when the image is made. Setting
# it only at run time leaves the built site pointing wherever the image was built for - which is how
# a production site ends up calling localhost. In the compose stack it is the API's service name;
# the browser never uses it, because Caddy sends /api/* straight to the API.

FROM node:22-alpine AS build
WORKDIR /app

# The manifests first: a change to source code then reuses the installed tree.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG API_ORIGIN=http://api:8080
ENV API_ORIGIN=$API_ORIGIN \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# The build output and the dependencies are all the server needs; the source stays in the builder.
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/package-lock.json ./package-lock.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
# next start reads the config for the rewrites and headers at boot.
COPY --from=build /app/next.config.ts ./next.config.ts

# The cover cache directory, owned by the user the site runs as. A named volume is created
# root-owned, and a directory this user cannot write is a cache that silently remembers nothing:
# the shop went back to Open Library for the same covers on every page view.
RUN mkdir -p /var/cache/azbakeya-covers && chown -R node:node /var/cache/azbakeya-covers

# The same rule as the API image: never root.
USER node
EXPOSE 3000

# /healthz is a route that answers without touching the API, so this checks the Next process rather
# than the whole stack. The compose healthcheck for the API is what proves the API is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "node_modules/next/dist/bin/next", "start"]
