import random
from concurrent.futures import ThreadPoolExecutor

import pytest

from monitoring.algorithms import binary_search, insertion_sort, merge_sort, quick_sort, selection_sort, sequential_search
from monitoring.concurrency import BufferClosed, SyncBuffer, race_demo
from monitoring.structures import CircularQueue, HashTable, LinkedList, Queue, SearchTree, Stack


@pytest.mark.parametrize("sort", [insertion_sort, selection_sort, merge_sort, quick_sort])
@pytest.mark.parametrize("values", [[], [4], [4, 2, 2, -1], list(range(30)), list(range(30, 0, -1))])
def test_sort(sort, values):
    data = values.copy()
    sort(data, key=lambda item: -item)
    assert data == sorted(values, reverse=True)


def test_quick_random_and_equal():
    rng = random.Random(17)
    for data in [[rng.randrange(20) for _ in range(2000)], [1] * 2000]:
        expected = sorted(data)
        quick_sort(data)
        assert data == expected


@pytest.mark.parametrize("search", [sequential_search, binary_search])
def test_search(search):
    values = [{"k": k} for k in [1, 4, 7]]
    assert search(values, 4, key=lambda item: item["k"]) == 1
    assert search(values, 0, key=lambda item: item["k"]) == -1
    assert search([], 8) == -1


def test_linked_ends_stack_and_queue():
    chain = LinkedList()
    chain.append(2)
    chain.prepend(1)
    assert list(chain) == [1, 2]
    assert (chain.pop_front(), chain.pop_front()) == (1, 2)
    assert chain.tail is None
    stack, queue = Stack(), Queue()
    for item in [1, 2, 3]:
        stack.push(item)
        queue.put(item)
    assert [stack.pop() for _ in range(3)] == [3, 2, 1]
    assert [queue.get() for _ in range(3)] == [1, 2, 3]
    for pop in (stack.pop, queue.get):
        with pytest.raises(IndexError):
            pop()


def test_ring_wrap():
    ring = CircularQueue(2)
    ring.put(1)
    ring.put(2)
    with pytest.raises(OverflowError):
        ring.put(3)
    assert ring.get() == 1
    ring.put(3)
    assert [ring.get(), ring.get()] == [2, 3]
    with pytest.raises(IndexError):
        ring.get()


def test_hash_collision_resize_update():
    class Key(int):
        def __hash__(self):
            return 0

    table = HashTable(2)
    for i in range(20):
        table.set(Key(i), i)
    table.set(Key(10), 99)
    assert table.size == 20 and table.get(Key(10)) == 99
    assert table.get(Key(19)) == 19 and table.get(Key(7)) == 7
    assert table.get(Key(44)) is None


def test_tree_sorted_and_lookup():
    tree = SearchTree()
    for key in [3, 1, 4, 2, 3]:
        tree.set(key, key * 10)
    tree.set(3, 12)
    assert list(tree.items()) == [(1, 10), (2, 20), (3, 12), (4, 40)]
    assert tree.get(3) == 12
    with pytest.raises(KeyError):
        tree.get(9)


def test_removal_middle_tail_collisions_and_tree_successor():
    chain = LinkedList()
    for value in range(4):
        chain.append(value)
    assert chain.remove(2) and chain.remove(3) and chain.tail.value == 1
    assert not chain.remove(10)
    table = HashTable()
    for key in [1, 9]:
        table.set(key, str(key))
    assert table.remove(1) and not table.remove(1) and table.get(9) == "9"
    tree = SearchTree()
    for key in [4, 1, 7, 5, 6]:
        tree.set(key, key)
    for key in [4, 7, 6, 5, 1]:
        assert tree.remove(key) and not tree.remove(key)
        assert all(k != key for k, _ in tree.items())
    assert tree.root is None


def test_threaded_buffer_exactly_once_and_shutdown():
    buffer = SyncBuffer(2)

    def produce(first):
        for value in range(first, first + 50):
            buffer.put(value)

    def consume():
        seen = []
        try:
            while True:
                seen.append(buffer.get())
        except BufferClosed:
            return seen

    with ThreadPoolExecutor(4) as pool:
        readers = [pool.submit(consume) for _ in range(2)]
        writers = [pool.submit(produce, start) for start in [0, 50]]
        try:
            for writer in writers:
                writer.result(timeout=4)
        finally:
            buffer.close()
        assert sorted(readers[0].result() + readers[1].result()) == list(range(100))
    with pytest.raises(BufferClosed):
        buffer.put(1)


def test_race_repeatable():
    for _ in range(10):
        assert race_demo() == {"esperado": 4, "sem_lock": 1, "com_lock": 4}
