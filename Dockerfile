FROM python:3.12-slim
WORKDIR /app
COPY --chmod=644 *.py *.html *.txt model.json topology.json ./
RUN pip install --no-cache-dir -r requirements.txt && mkdir /tls && chown 10001:10001 /tls
USER 10001:10001
ENV PYTHONDONTWRITEBYTECODE=1
CMD ["python","console_server.py"]
