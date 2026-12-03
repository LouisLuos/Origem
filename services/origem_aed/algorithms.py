"""Ordenações in-place, inserção ordenada e buscas por chave; sem sort, sorted ou bisect."""


def identity(value):
    return value


def ordered_insert(values, item, key=identity):
    """Insere um item mantendo a lista ordenada de forma estável (O(n) tempo, O(1) espaço auxiliar)."""
    target_key = key(item)
    values.append(item)
    j = len(values) - 1
    while j > 0 and target_key < key(values[j - 1]):
        values[j] = values[j - 1]
        j -= 1
    values[j] = item
    return j


def insertion_sort(values, key=identity):
    for i in range(1, len(values)):
        item = values[i]
        j = i
        while j and key(item) < key(values[j - 1]):
            values[j] = values[j - 1]
            j -= 1
        values[j] = item


def selection_sort(values, key=identity):
    for i in range(len(values)):
        smallest = i
        for j in range(i + 1, len(values)):
            if key(values[j]) < key(values[smallest]):
                smallest = j
        values[i], values[smallest] = values[smallest], values[i]


def merge_sort(values, key=identity):
    aux = [None] * len(values)

    def sort(lo, hi):
        if hi - lo < 2:
            return
        mid = (lo + hi) // 2
        sort(lo, mid)
        sort(mid, hi)
        left, right = lo, mid
        for pos in range(lo, hi):
            if right == hi or (left < mid and not key(values[right]) < key(values[left])):
                aux[pos] = values[left]
                left += 1
            else:
                aux[pos] = values[right]
                right += 1
        for pos in range(lo, hi):
            values[pos] = aux[pos]

    sort(0, len(values))


def quick_sort(values, key=identity):
    # Recursão somente na menor partição limita o espaço da pilha a O(log n).
    def sort(lo, hi):
        while lo < hi:
            pivot = key(values[(lo + hi) // 2])
            left, right = lo, hi
            while left <= right:
                while key(values[left]) < pivot:
                    left += 1
                while pivot < key(values[right]):
                    right -= 1
                if left <= right:
                    values[left], values[right] = values[right], values[left]
                    left += 1
                    right -= 1
            if right - lo < hi - left:
                sort(lo, right)
                lo = left
            else:
                sort(left, hi)
                hi = right

    sort(0, len(values) - 1)


def sequential_search(values, target, key=identity):
    for i, item in enumerate(values):
        if key(item) == target:
            return i
    return -1


def binary_search(values, target, key=identity):
    """Recebe vetor ordenado pela mesma chave."""
    lo, hi = 0, len(values) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        value = key(values[mid])
        if value == target:
            return mid
        if value < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1

