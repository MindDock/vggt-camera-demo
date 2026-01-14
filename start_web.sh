#!/bin/bash

# Activate virtual environment
source venv/bin/activate

# Function to cleanup background processes on exit
cleanup() {
    echo "Stopping servers..."
    kill $BACKEND_PID $FRONTEND_PID
    exit
}

trap cleanup SIGINT

echo "Starting FastAPI Backend..."
uvicorn web.backend.web_server:app --reload --port 8000 &
BACKEND_PID=$!

echo "Starting React Frontend..."
cd web/frontend
npm run dev &
FRONTEND_PID=$!

echo "Web App running at http://localhost:5173"
echo "Backend running at http://localhost:8000"
echo "Press Ctrl+C to stop"

wait
