#!/usr/bin/python3 -I
"""relay.py: 127.0.0.1:3128 inside the sandbox -> the gate's unix socket.
Chromium cannot use a unix socket as its proxy. No rules here: the gate has them."""
import asyncio

GATE, HOST, PORT, MAX_OPEN = "/s/gate.sock", "127.0.0.1", 3128, 96
count = 0


async def pump(r, w):
    while data := await r.read(65536):
        w.write(data)
        await w.drain()
    if w.can_write_eof():
        w.write_eof()


async def serve(r, w):
    global count
    if count >= MAX_OPEN:
        w.close()
        return
    count += 1
    gw = None
    try:
        gr, gw = await asyncio.open_unix_connection(GATE)
        await asyncio.gather(pump(r, gw), pump(gr, w))
    except OSError:
        pass
    finally:
        count -= 1
        for x in (gw, w):
            if x is not None:
                x.close()


async def main():
    server = await asyncio.start_server(serve, HOST, PORT, backlog=128)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
