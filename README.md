<<<<<<< HEAD
# Harry OS

Harry OS is a Process Lifecycle Visualization Tool built for an operating systems project. It graphically demonstrates how processes move through the `Created`, `Ready`, `Running`, `Waiting`, and `Terminated` states while also showing context switches, scheduler decisions, and changing resource usage.

## Project stack

- HTML
- CSS
- TypeScript
- JavaScript
- Node.js
- Express
- React + Vite

## Main features

- Interactive lifecycle board for all five major process states
- Playback controls to play, pause, restart, and step through the simulation
- Multiple scheduling scenarios including FCFS, Round Robin, and Priority scheduling
- Live ready queue, waiting queue, and CPU owner display
- Context-switch counter and scheduler decision feed
- CPU, memory, and I/O utilization meters
- Process table with arrival time, priority, waiting time, turnaround time, and CPU progress

## Run the project

```bash
npm install
npm run dev
```

Frontend: [http://localhost:5173](http://localhost:5173)

Backend: [http://localhost:8787](http://localhost:8787)

## API endpoints

- `GET /api/health`
- `GET /api/project`
- `GET /api/scenarios`

## Project idea

This system is designed to help explain operating system concepts visually during presentation or viva. It focuses on:

- process state transitions
- CPU scheduling behavior
- preemption and context switching
- I/O wait handling
- resource usage observation
=======
# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
>>>>>>> 1d1721b622f7e735a2d24d207f20c2dacb4cc11a
