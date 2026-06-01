FROM node:18-alpine

# Create app directory and data volume directory
WORKDIR /app
RUN mkdir -p /app/data

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy application code
COPY . .

# Set the database path to point to the volume
ENV DB_PATH=/app/data/database.sqlite

# Expose the API port
EXPOSE 8000

# Entrypoint script: Check if DB exists in volume, if not initialize it, then start the server.
CMD ["sh", "-c", "if [ ! -f /app/data/database.sqlite ]; then echo 'Initializing DB...'; node init-db.js; fi && node server.js"]
