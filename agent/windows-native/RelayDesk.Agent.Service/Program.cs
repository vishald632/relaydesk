using RelayDesk.Agent.Service;

if (args.FirstOrDefault() == "--uninstall-worker") { Environment.ExitCode = await RelayDesk.Agent.Desktop.RemoteUninstall.RunAsync(args); return; }

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options => options.ServiceName = "RelayDesk Agent Health Service");
builder.Services.AddHostedService<HealthWorker>();
builder.Services.AddHostedService<ServiceIpcWorker>();
builder.Services.AddHostedService<DesktopSessionSupervisor>();
await builder.Build().RunAsync();
