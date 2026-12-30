using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;

namespace RelayDesk.Viewer;

internal sealed class ViewerWindow : Window
{
    private readonly LaunchRequest _launch;
    private readonly SessionClient _session;
    private readonly VideoHost _video=new();
    private readonly TextBlock _status=new(){Text="Opening secure session…",Margin=new Thickness(12),TextWrapping=TextWrapping.Wrap};
    private readonly TextBlock _stats=new(){Margin=new Thickness(12,4,12,8)};
    private readonly TextBlock _safetyStatus=new(){Margin=new Thickness(12,4,12,8),Text="Privacy: Off · Local input: Allowed"};
    private readonly ComboBox _monitors=new(){MinWidth=160,Margin=new Thickness(4)};
    private readonly Button _resumeDisplayInput=new(){Content="Resume input on this screen",Margin=new Thickness(4),Visibility=Visibility.Collapsed};
    private bool _displaySwitching;
    private bool _displayNeedsConfirmation;
    private bool _displayCanConfirm;
    private readonly ComboBox _quality=new(){MinWidth=140,Margin=new Thickness(4)};
    private readonly CheckBox _relayOnly=new(){Content="Force TURN on reconnect (test)",Margin=new Thickness(8)};
    private readonly CheckBox _software=new(){Content="Software decode on reconnect (test)",Margin=new Thickness(8)};
    private readonly Button _control=new(){Content="Acquire control",Margin=new Thickness(4)};
    private readonly List<Button> _controlButtons=[];
    private readonly CancellationTokenSource _lifetime=new();
    private CancellationTokenSource? _connection;
    private NativeMedia? _media;
    private JsonElement? _latestMedia;
    private readonly DispatcherTimer _poll=new(){Interval=TimeSpan.FromSeconds(1)};
    private readonly InputPump _input;
    private readonly Stopwatch _attempt=new();
    private Task _connectTask=Task.CompletedTask;
    private Task? _keepAlive;
    private bool _closing,_closed,_connecting,_connected,_privacy,_blocked,_loadingMonitors,_lostControl;
    private long _frames,_bytes,_lastStats;
    private bool _pollBusy;
    private readonly SemaphoreSlim _teardownGate=new(1,1);
    private int _retries;
    private DateTimeOffset _streamStarted;
    private DateTimeOffset? _disconnectedSince;
    private bool _firstFrame;
    private WindowStyle _oldStyle;
    private WindowState _oldState;
    public ViewerWindow(LaunchRequest launch)
    {
        _launch=launch;_session=new SessionClient(launch.Server);_input=new InputPump(_session,InputFailed);_session.InputFailure+=message=>Dispatcher.InvokeAsync(()=>InputFailed(message));
        Title="Nexas Remote Native Viewer 0.1.2 · preview";Width=1440;Height=900;MinWidth=820;MinHeight=550;
        Background=new SolidColorBrush(Color.FromRgb(10,18,28));Foreground=Brushes.Gainsboro;
        var root=new DockPanel();var top=new StackPanel();DockPanel.SetDock(top,Dock.Top);root.Children.Add(top);
        var toolbar=new WrapPanel{Margin=new Thickness(8)};top.Children.Add(toolbar);
        AddButton(toolbar,"Reconnect",()=>ReconnectAsync());
        AddButton(toolbar,"Full screen",()=>{if(WindowStyle==WindowStyle.None){WindowStyle=_oldStyle;WindowState=_oldState;}else{_oldStyle=WindowStyle;_oldState=WindowState;WindowStyle=WindowStyle.None;WindowState=WindowState.Maximized;}return Task.CompletedTask;});
        toolbar.Children.Add(_control);_control.Click+=async(_,_)=>await ActionAsync(AcquireControlAsync);
        toolbar.Children.Add(_monitors);
        _monitors.SelectionChanged+=async(_,_)=>{
            if(!_loadingMonitors&&_monitors.SelectedItem is MonitorItem item&&_session.HasControl)
                await ActionAsync(()=>SwitchDisplayAsync(item));
        };
        toolbar.Children.Add(_resumeDisplayInput);
        _resumeDisplayInput.Click+=(_,_)=>{
            if(!_displayCanConfirm||!_session.HasControl)return;
            _displayNeedsConfirmation=false;
            _displayCanConfirm=false;
            _status.Text="Remote input active on the selected screen.";
            SetControls();
        };
        _quality.ItemsSource=new[]{"Auto HD · 60 FPS","Balanced · 30 FPS","Low bandwidth"};_quality.SelectedIndex=0;toolbar.Children.Add(_quality);
        _quality.SelectionChanged+=async(_,_)=>{if(_connected&&_session.HasControl)await ActionAsync(UpdateQualityAsync);};
        AddButton(toolbar,"Privacy on/off",()=>ToggleSafetyAsync(true),true);
        AddButton(toolbar,"Block/allow local input",()=>ToggleSafetyAsync(false),true);
        AddButton(toolbar,"Send clipboard",SendClipboardAsync,true);
        AddButton(toolbar,"Ctrl+Alt+Delete",()=>ConfirmedAsync("secure-attention",new{}),true);
        AddButton(toolbar,"Alt+Tab",()=>ConfirmedAsync("input",new{action="key",key="ALT+TAB"}),true);
        AddButton(toolbar,"Windows key",()=>ConfirmedAsync("input",new{action="key",key="WIN"}),true);
        AddButton(toolbar,"Restart…",()=>PowerAsync("system-restart"),true);
        AddButton(toolbar,"Shutdown…",()=>PowerAsync("system-shutdown"),true);
        AddButton(toolbar,"Save diagnostics",SaveDiagnosticsAsync);
        AddButton(toolbar,"Disconnect",()=>{Close();return Task.CompletedTask;});
        top.Children.Add(_safetyStatus);
        var tests=new WrapPanel();tests.Children.Add(_relayOnly);tests.Children.Add(_software);top.Children.Add(tests);
        var bottom=new StackPanel();bottom.Children.Add(_status);bottom.Children.Add(_stats);DockPanel.SetDock(bottom,Dock.Bottom);root.Children.Add(bottom);
        root.Children.Add(_video);Content=root;
        _video.Input+=(payload,kind)=>_input.Enqueue(payload,kind);
        Deactivated+=(_,_)=>_video.ReleaseHeld();
        PreviewMouseDown+=(_,_)=>_session.LastActivity=Environment.TickCount64;
        PreviewKeyDown+=(_,e)=>{_session.LastActivity=Environment.TickCount64;if(e.Key==System.Windows.Input.Key.Escape&&WindowStyle==WindowStyle.None){WindowStyle=_oldStyle;WindowState=_oldState;}};
        Loaded+=async(_,_)=>{_connectTask=InitializeAsync();await _connectTask;};
        Closing+=ClosingAsync;
        _poll.Tick+=Poll;_poll.Start();SetControls();
    }
    private void AddButton(Panel panel,string label,Func<Task> action,bool needsControl=false)
    {
        var button=new Button{Content=label,Margin=new Thickness(4),Padding=new Thickness(10,7,10,7)};
        button.Click+=async(_,_)=>await ActionAsync(action);panel.Children.Add(button);if(needsControl)_controlButtons.Add(button);
    }
    private async Task ActionAsync(Func<Task> action){try{await action();}catch(Exception ex){_status.Text=ex.Message;}}
    private async Task InitializeAsync()
    {
        try {await _session.RedeemAsync(_launch.Ticket,_lifetime.Token);await ConnectAsync();}
        catch(Exception ex){if(!_closing)_status.Text=ex.Message;}
    }
    private async Task ConnectAsync()
    {
        if(_connecting||_closing)return;
        _connecting=true;
        try {
            for(int retries=0;;retries++) {
                _attempt.Restart();_connected=false;_lostControl=false;_firstFrame=false;_disconnectedSince=null;
                _connection=CancellationTokenSource.CreateLinkedTokenSource(_lifetime.Token);var token=_connection.Token;
                _session.Mark($"connection_attempt_{retries+1}");
                SetControls();_status.Text="Preparing native video…";
                try {await ConnectOnceAsync(token);return;}
                catch(Exception ex) {
                    bool retry=StartupRecovery.ShouldRetry(ex,retries,token.IsCancellationRequested||_closing);
                    try{if(_media is not null)_latestMedia=_media.Status();}catch(Exception){}
                    await TearDownAsync(false);
                    if(_closing)return;
                    if(!retry) {
                        _status.Text=(ex is OperationCanceledException?"Connection cancelled or timed out. Reopen from the dashboard if the login expired.":ex.Message)
                            +(retries>0?" Automatic startup recovery has stopped. Save diagnostics.":"");
                        return;
                    }
                    _session.Mark("startup_retry_new_session");
                    _status.Text=$"Temporary connection failure. Starting a new receiving connection ({retries+1}/{StartupRecovery.MaxRetries})…";
                    await Task.Delay(TimeSpan.FromSeconds(retries+1),_lifetime.Token);
                }
            }
        }
        catch(OperationCanceledException)when(_lifetime.IsCancellationRequested){}
        finally{_connecting=false;SetControls();}
    }
    private async Task ConnectOnceAsync(CancellationToken token)
    {
        var ice=await _session.BootstrapAsync(token);
        Title=$"{_session.Device.GetProperty("name").GetString()} · Nexas Remote Native Viewer 0.1.2";
        _loadingMonitors=true;_monitors.Items.Clear();
        if(_session.Device.TryGetProperty("monitors",out var monitors))foreach(var monitor in monitors.EnumerateArray())_monitors.Items.Add(new MonitorItem(monitor.GetProperty("id").GetString()!,monitor.TryGetProperty("name",out var name)?name.GetString()??"Display":"Display"));
        var selected=_session.Device.TryGetProperty("selectedMonitorId",out var selectedId)?selectedId.GetString():null;
        _monitors.SelectedItem=_monitors.Items.Cast<MonitorItem>().FirstOrDefault(m=>m.Id==selected)??_monitors.Items.Cast<MonitorItem>().FirstOrDefault();_loadingMonitors=false;
        await _session.StartAsync(token,_quality.SelectedIndex==0?60:30,_quality.SelectedIndex==2?1280:1920);
        _keepAlive=KeepAliveAsync(token);
        nint hwnd=_video.Window;bool relay=_relayOnly.IsChecked==true,software=_software.IsChecked==true;
        _media=await Task.Run(()=>new NativeMedia(hwnd,ice,relay,software),token);
        var subscription=await _session.SubscribeAsync(token);
        var offer=subscription.GetProperty("sessionDescription").GetProperty("sdp").GetString()!;
        _session.RecordDescription("offer_summary",offer);
        var answer=await _media.AnswerAsync(offer,token);
        _session.RecordDescription("answer_summary",answer);
        _session.Mark("answer_ready");
        await _session.CallAsync(_session.DevicePath+"/realtime/answer",new{viewerId=_session.ViewerId,subscriberSessionId=subscription.GetProperty("subscriberSessionId").GetString(),sessionDescription=new{type="answer",sdp=answer}},token);
        _session.Mark("answer_accepted");_media.RequestKeyframe();
        _connected=true;_streamStarted=DateTimeOffset.UtcNow;_frames=0;_bytes=0;_lastStats=Environment.TickCount64;
        _status.Text="Transport negotiating · waiting for first decoded frame…";
    }
    private async Task KeepAliveAsync(CancellationToken token)
    {
        using var timer=new PeriodicTimer(TimeSpan.FromSeconds(8));
        try {while(await timer.WaitForNextTickAsync(token)) {
            var state=await _session.KeepAliveAsync(token);
            if(!_session.HasControl&&_video.ControlEnabled){_video.ReleaseHeld();_input.Clear();_privacy=false;_blocked=false;}
            if(state.GetProperty("generation").GetInt64()!=_session.Generation){_status.Text="Video publication changed. Reconnecting…";QueueReconnect();return;}
            if(_session.HasControl) {
                if(_privacy)try{await _session.ConfirmedCommandAsync("privacy-screen",new{enabled=true,renewOnly=true,durationSec=30},token);}catch(Exception)when(!token.IsCancellationRequested){_privacy=false;_status.Text="Privacy renewal was not confirmed; enable it again explicitly if needed.";}
                if(_blocked)try{await _session.ConfirmedCommandAsync("local-input",new{enabled=true,renewOnly=true,durationSec=30},token);}catch(Exception)when(!token.IsCancellationRequested){_blocked=false;_status.Text="Input-block renewal was not confirmed; local input will restore on expiry.";}
            }
            SetControls();
        }}
        catch(OperationCanceledException)when(token.IsCancellationRequested){}
        catch(Exception ex){
            // A publisher replacement invalidates the old generation. Reconnect
            // only when it is still active; a pause or explicit stop must stay stopped.
            if(ex is ApiFailure{Status:HttpStatusCode.Conflict} && !token.IsCancellationRequested)try {
                var fresh=await _session.CallAsync(_session.DevicePath+"/realtime/state?startup=1",null,token);
                if(fresh.GetProperty("desiredActive").GetBoolean()&&!fresh.GetProperty("localPaused").GetBoolean()&&fresh.GetProperty("generation").GetInt64()!=_session.Generation){
                    _status.Text="Video publication changed. Reconnecting…";QueueReconnect();return;
                }
            }catch(Exception)when(!token.IsCancellationRequested){}
            _status.Text="Session check failed: "+ex.Message;_video.ControlEnabled=false;_privacy=false;_blocked=false;_ = Dispatcher.InvokeAsync(async()=>{await TearDownAsync(false);SetControls();});
        }
    }
    private void QueueReconnect()
    {
        // A publisher may restart while the initial offer/answer is still pending.
        // Finish cancelling that attempt before reconnecting, otherwise the
        // _connecting guard discards the restart and leaves no keepalive loop.
        var pending=_connectTask;_connection?.Cancel();
        _ = Dispatcher.InvokeAsync(async()=>{
            try{await pending;}catch(Exception){}
            if(!_closing)await ReconnectAsync();
        });
    }
    private async void Poll(object? sender,EventArgs args)
    {
        if(_media is null||_closing||_pollBusy)return;
        _pollBusy=true;
        try {
            var state=_media.Status();_latestMedia=state;_video.VideoWidth=state.GetProperty("width").GetInt32();_video.VideoHeight=state.GetProperty("height").GetInt32();
            long frames=state.GetProperty("frames").GetInt64(),bytes=state.GetProperty("bytes").GetInt64();long now=Environment.TickCount64;
            var elapsed=Math.Max(1,now-_lastStats);var fps=Math.Max(0,frames-_frames)*1000d/elapsed;var kbps=Math.Max(0,bytes-_bytes)*8d/elapsed;
            _frames=frames;_bytes=bytes;_lastStats=now;
            _stats.Text=$"{_video.VideoWidth} × {_video.VideoHeight} · {fps:F0} rendered FPS · {kbps:F0} kbps video · {state.GetProperty("decoder").GetString()} · {state.GetProperty("path").GetString()} · packet loss/RTT: not available";
            // Startup owns its media instance and failure recovery until the
            // answer is accepted; do not dispose it concurrently from this poll.
            if(_connecting)return;
            if(frames>0&&!_firstFrame){_firstFrame=true;_session.Mark("first_frame");_status.Text=$"Connected · first frame ≈{_attempt.Elapsed.TotalSeconds:F1} s · "+(_session.HasControl?"Control active":"View only");SetControls();}
            string? error=state.GetProperty("error").GetString();int connection=state.GetProperty("state").GetInt32();
            if(connection==3)_disconnectedSince??=DateTimeOffset.UtcNow;else _disconnectedSince=null;
            if(!string.IsNullOrEmpty(error))throw new InvalidOperationException(error);
            if(!_connecting&&_connected&&(connection>=4||(_disconnectedSince is {} lostAt&&DateTimeOffset.UtcNow-lostAt>TimeSpan.FromSeconds(10))||(!_firstFrame&&DateTimeOffset.UtcNow-_streamStarted>TimeSpan.FromSeconds(20)))) {
                if(_retries++<2){_status.Text="Reconnecting native video…";await ReconnectAsync();}
                else{await TearDownAsync(false);_status.Text="Video could not recover after two attempts. Save diagnostics and use the browser viewer.";SetControls();}
            }
            // A static desktop can legitimately have no new frames. Never restart just for zero FPS.
        }catch(Exception ex){if(!_closing){await TearDownAsync(false);_status.Text=ex.Message;SetControls();}}
        finally{_pollBusy=false;}
    }
    private async Task ReconnectAsync()
    {
        if(_connecting||_closing||_session.DeviceId=="")return;
        _connectTask=RestartCoreAsync();await _connectTask;
    }
    private async Task RestartCoreAsync()
    {
        _connecting=true;
        _video.ReleaseHeld();try{await _input.Drained.WaitAsync(TimeSpan.FromSeconds(3));}catch(TimeoutException){}
        await TearDownAsync(false);_connecting=false;if(!_closing)await ConnectAsync();
    }
    private async Task TearDownAsync(bool end)
    {
        await _teardownGate.WaitAsync();
        try {
        _connected=false;_displayNeedsConfirmation=false;_displayCanConfirm=false;_video.ControlEnabled=false;_input.Clear();_privacy=false;_blocked=false;
        _connection?.Cancel();var keep=_keepAlive;_keepAlive=null;if(keep is not null)try{await keep;}catch(OperationCanceledException){}
        var media=_media;_media=null;if(media is not null)await Task.Run(media.Dispose);
        if(_session.DeviceId!="")await _session.StopAsync(end);
        _connection?.Dispose();_connection=null;
        } finally{_teardownGate.Release();}
    }
    private async Task SwitchDisplayAsync(MonitorItem item)
    {
        if(_displaySwitching||!_connected||_connection is null)return;
        var token=_connection.Token;
        _displaySwitching=true;
        _displayNeedsConfirmation=true;
        _displayCanConfirm=false;
        _input.Clear();
        _video.ReleaseHeld();
        SetControls();
        _status.Text="Switching screen. Remote input is paused.";
        try
        {
            await _input.Drained;
            token.ThrowIfCancellationRequested();
            var changed=await _session.CallAsync(_session.DevicePath+"/realtime/switch",new {monitorId=item.Id},token);
            if(changed.TryGetProperty("captureConfirmation",out var supported)&&supported.GetBoolean())
            {
                var revision=changed.GetProperty("monitorRevision").GetInt64();
                using var deadline=CancellationTokenSource.CreateLinkedTokenSource(token);
                deadline.CancelAfter(TimeSpan.FromSeconds(8));
                while(true)
                {
                    var state=await _session.CallAsync(_session.DevicePath+"/realtime/state?startup=1",null,deadline.Token);
                    if(state.GetProperty("generation").GetInt64()!=_session.Generation)
                        throw new InvalidOperationException("The video session changed. Reconnect and choose a screen.");
                    if(state.TryGetProperty("monitorCapture",out var ready)&&ready.ValueKind==JsonValueKind.Object&&
                        ready.GetProperty("monitorRevision").GetInt64()==revision&&ready.GetProperty("monitorId").GetString()==item.Id)break;
                    await Task.Delay(400,deadline.Token);
                }
            }
            _media?.RequestKeyframe();
            _displayCanConfirm=true;
            _status.Text="Resume input when you see the selected screen.";
        }
        catch(OperationCanceledException)when(token.IsCancellationRequested){}
        catch(OperationCanceledException){_status.Text="Screen confirmation timed out. Select a different screen or reconnect.";}
        finally{_displaySwitching=false;SetControls();}
    }
    private void SetControls()
    {
        bool control=_connected&&_firstFrame&&_session.HasControl&&!_lostControl&&!_closing;
        _video.ControlEnabled=control&&!_displayNeedsConfirmation;
        foreach(var button in _controlButtons)button.IsEnabled=control;
        _resumeDisplayInput.Visibility=control&&_displayCanConfirm?Visibility.Visible:Visibility.Collapsed;
        _control.IsEnabled=_connected&&!_session.ViewOnly&&!_session.HasControl;
        _control.Content=_session.ViewOnly?"View-only session":_session.HasControl?"Control active":"Acquire control";
        _monitors.IsEnabled=control&&!_displaySwitching;_quality.IsEnabled=control;
        _relayOnly.IsEnabled=!_connecting&&!_closing;_software.IsEnabled=!_connecting&&!_closing;
        _safetyStatus.Text=$"Privacy: {(_privacy?"On (leased)":"Off")} · Local input: {(_blocked?"Blocked (leased)":"Allowed")}";
    }
    private void InputFailed(string message){_lostControl=true;_video.ControlEnabled=false;_status.Text=message;SetControls();_ = Dispatcher.InvokeAsync(async()=>{await TearDownAsync(false);SetControls();});}
    private async Task AcquireControlAsync()
    {
        var control=await _session.CallAsync(_session.DevicePath+"/control/acquire",new{force=false},_lifetime.Token);
        using var wrapped=JsonDocument.Parse("{\"control\":"+control.GetRawText()+"}");_session.UpdateControl(wrapped.RootElement);SetControls();
        _status.Text=_session.HasControl?"Control acquired.":"Another technician currently has control. This session remains view only.";
    }
    private async Task ConfirmedAsync(string type,object payload){
        if(_displayNeedsConfirmation&&(type is "input" or "secure-attention"))
            throw new InvalidOperationException("Confirm the visible screen before sending input.");
        await _session.ConfirmedCommandAsync(type,payload,_lifetime.Token);_status.Text="Command completed.";}
    private async Task ToggleSafetyAsync(bool privacy)
    {
        bool enable=privacy?!_privacy:!_blocked;
        await _session.ConfirmedCommandAsync(privacy?"privacy-screen":"local-input",new{enabled=enable,durationSec=30},_lifetime.Token);
        if(privacy)_privacy=enable;else _blocked=enable;SetControls();
    }
    private async Task SendClipboardAsync()
    {
        if(!Clipboard.ContainsText()){_status.Text="Your clipboard contains no text.";return;}
        var text=Clipboard.GetText();if(text.Length>10000)throw new InvalidOperationException("Clipboard text is limited to 10,000 characters.");
        await ConfirmedAsync("clipboard-set",new{text});
    }
    private async Task PowerAsync(string type)
    {
        if(MessageBox.Show(type=="system-restart"?"Restart the remote computer in 60 seconds?":"Shut down the remote computer in 60 seconds?","Nexas Remote",MessageBoxButton.YesNo,MessageBoxImage.Question)!=MessageBoxResult.Yes)return;
        await ConfirmedAsync(type,new{delaySeconds=60});
    }
    private async Task UpdateQualityAsync()
    {
        var low=_quality.SelectedIndex==2;var fps=_quality.SelectedIndex==0?60:30;var width=low?1280:1920;
        await _session.CallAsync(_session.DevicePath+"/realtime/keepalive",new{viewerId=_session.ViewerId,generation=_session.Generation,fps,maxWidth=width},_lifetime.Token);
        _media?.SetBitrate(low?1500000u:fps==60?8000000u:4000000u);
    }
    private Task SaveDiagnosticsAsync()
    {
        var dialog=new SaveFileDialog{Filter="RelayDesk diagnostics (*.json)|*.json",FileName="RelayDesk-native-viewer-diagnostics.json"};
        if(dialog.ShowDialog(this)==true){_session.SaveDiagnostics(dialog.FileName,_latestMedia);_status.Text="Diagnostics saved (no tickets, tokens, clipboard text or SDP).";}
        return Task.CompletedTask;
    }
    private async void ClosingAsync(object? sender,CancelEventArgs args)
    {
        if(_closed)return;args.Cancel=true;if(_closing)return;_closing=true;_poll.Stop();
        _video.ReleaseHeld();try{await _input.Drained.WaitAsync(TimeSpan.FromSeconds(3));}catch(TimeoutException){}
        _lifetime.Cancel();_connection?.Cancel();
        try{await _connectTask;}catch(Exception){}
        await TearDownAsync(true);_session.Dispose();_lifetime.Dispose();_closed=true;Close();
    }
    private sealed record MonitorItem(string Id,string Name){public override string ToString()=>Name;}
}
