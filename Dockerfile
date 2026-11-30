# Same hosting form as the abdominal ultrasound simulator: Render Web Service from the root Dockerfile.
# Only the app/ folder (static files + the standard-library server) goes into the image.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

WORKDIR /srv
COPY app/ ./app/
COPY LICENSE ./LICENSE

USER 10001:10001
EXPOSE 8080
CMD ["python", "app/serve.py"]
