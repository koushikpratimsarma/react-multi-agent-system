"""Cancel the actual research task and all children before acknowledging Stop."""
import asyncio
from contextlib import aclosing

from agents.deep_research.run_queue import finish_run, run_phase


async def controlled_stream(source, run_id, completed_phase="completed", *, check_phase=run_phase, finish=finish_run):
    queue = asyncio.Queue(maxsize=32)
    stopped = asyncio.Event()

    async def produce():
        try:
            async with aclosing(source):
                async for frame in source:
                    await queue.put(("frame", frame))
            await queue.put(("done", None))
        except Exception as exc:
            await queue.put(("error", exc))

    producer = asyncio.create_task(produce())

    async def close_producer():
        if not producer.done() and not producer.cancelling():
            producer.cancel()
        await asyncio.shield(asyncio.gather(producer, return_exceptions=True))

    def wake(kind, value=None):
        if queue.full():
            queue.get_nowait()
        queue.put_nowait((kind, value))

    async def watch():
        try:
            while True:
                if await check_phase(run_id) in ("cancel_requested", "cancelled"):
                    await close_producer()
                    await finish(run_id, "cancelled")
                    stopped.set()
                    wake("cancelled")
                    return
                await asyncio.sleep(0.25)
        except Exception as exc:
            await close_producer()
            wake("error", exc)

    watcher = asyncio.create_task(watch())
    outcome = "cancelled"
    cancelled = False
    try:
        while True:
            kind, value = await queue.get()
            if stopped.is_set() or kind == "cancelled":
                cancelled = True
                break
            if kind == "error":
                outcome = "failed"
                raise value
            if kind == "done":
                outcome = completed_phase() if callable(completed_phase) else completed_phase
                break
            yield value
    finally:
        watcher.cancel()
        await asyncio.gather(watcher, return_exceptions=True)
        await close_producer()
        if not stopped.is_set():
            phase = await finish(run_id, outcome)
            cancelled = cancelled or phase == "cancelled"
    if cancelled:
        yield 'data: {"type":"deep_research_cancelled","data":{"acknowledged":true}}\n\n'
