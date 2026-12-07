# Mesma versão da instalação existente; o adaptador não altera o schema do banco.
FROM evoapicloud/evolution-api@sha256:966625532d9076a2381e973a271307d107e6f070450de3abeeea8bd18be07252 AS build
WORKDIR /evolution
ADD --checksum=sha256:4aee3973d0cc71e870049c4157642bcb7855050429b3dd455fef29f6c90b9861 https://codeload.github.com/evolution-foundation/evolution-api/tar.gz/cd800f2976e1e5b682fbf86a01ee4d85ae61f370 /tmp/evolution-source.tar.gz
RUN mkdir -p /tmp/evolution-source && tar -xzf /tmp/evolution-source.tar.gz -C /tmp/evolution-source --strip-components=1 && cp -r /tmp/evolution-source/src ./src && cp /tmp/evolution-source/tsconfig.json ./tsconfig.json
COPY integrations/evolution-channel/router.ts integrations/evolution-channel/patch.mjs /vorka-adapter/
RUN node /vorka-adapter/patch.mjs && npm run build

FROM evoapicloud/evolution-api@sha256:966625532d9076a2381e973a271307d107e6f070450de3abeeea8bd18be07252
WORKDIR /evolution
COPY --from=build /evolution/dist ./dist
LABEL org.vorka.adapter="channel-v1" org.vorka.upstream="2.3.7-cd800f2976e1e5b682fbf86a01ee4d85ae61f370"
