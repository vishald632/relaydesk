namespace RelayDesk.Agent.Core;

// Owned by one capture loop, never shared with the UI or encoder callback.
// Only GPU handles are retained. Inactive monitors have no capture loop or pixels.
public sealed class CaptureResourceCache<TKey, TValue>(int capacity) : IDisposable
    where TKey : notnull where TValue : IDisposable
{
    private readonly Dictionary<TKey, TValue> _items = new();
    private readonly LinkedList<TKey> _lru = new();
    public int Count => _items.Count;
    public TValue GetOrCreate(TKey key, Func<TValue> create)
    {
        if (_items.TryGetValue(key, out var value))
        {
            _lru.Remove(key); _lru.AddLast(key); return value;
        }
        // Failed initialization must leave the currently working output intact.
        value = create();
        Add(key, value);
        return value;
    }
    public void Add(TKey key, TValue value)
    {
        if (capacity < 1) throw new ArgumentOutOfRangeException(nameof(capacity));
        Remove(key);
        _items.Add(key, value); _lru.AddLast(key);
        while (_items.Count > capacity) Remove(_lru.First!.Value);
    }
    public void Remove(TKey key)
    {
        if (!_items.Remove(key, out var value)) return;
        _lru.Remove(key); value.Dispose();
    }
    public void Dispose()
    {
        foreach (var value in _items.Values) value.Dispose();
        _items.Clear(); _lru.Clear();
    }
}
