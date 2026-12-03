"""Canal produtor-consumidor e experimento de atualização perdida."""
from threading import Barrier, Condition, Lock, Thread

from .structures import CircularQueue


class BufferClosed(Exception):
    pass


class SyncBuffer:
    def __init__(self, capacity):
        self.queue = CircularQueue(capacity)
        self.condition = Condition()
        self.closed = False

    def put(self, value):
        with self.condition:
            self.condition.wait_for(lambda: self.closed or self.queue.size < len(self.queue.slots))
            if self.closed:
                raise BufferClosed
            self.queue.put(value)
            self.condition.notify_all()

    def get(self):
        with self.condition:
            self.condition.wait_for(lambda: self.closed or self.queue.size > 0)
            if not self.queue.size:
                raise BufferClosed
            value = self.queue.get()
            self.condition.notify_all()
            return value

    def close(self):
        with self.condition:
            self.closed = True
            self.condition.notify_all()


def race_demo(workers=4):
    if workers < 2:
        raise ValueError("use pelo menos duas threads")

    def run(safe):
        barrier = Barrier(workers)
        lock = Lock()
        counter = 0

        def increment():
            nonlocal counter
            if safe:
                barrier.wait()
                with lock:
                    counter += 1
            else:
                previous = counter
                barrier.wait()  # Todas leram o mesmo valor antes da primeira escrita.
                counter = previous + 1

        threads = [Thread(target=increment) for _ in range(workers)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        return counter

    return {"esperado": workers, "sem_lock": run(False), "com_lock": run(True)}


if __name__ == "__main__":
    print(race_demo())

