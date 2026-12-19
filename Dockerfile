FROM nginx:1.27-alpine

ARG SOURCE_COMMIT=dev
RUN echo "$SOURCE_COMMIT" > /etc/nuvio-build-id

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh
COPY index.html styles.css app.js gemini.js huggingface.js llm-json.js suggest-llm.js main.js runtime-config.js /usr/share/nginx/html/

EXPOSE 80
ENTRYPOINT ["/docker-entrypoint.sh"]