FROM python:3.12-alpine
WORKDIR /app
COPY server.py .
ENV PYTHONUNBUFFERED=1 PORT=8101
EXPOSE 8101 8201
CMD ["python", "server.py"]
